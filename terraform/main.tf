# =====================================================================
# Module 9 (bonus) : deploiement local avec Terraform et le provider Docker
# Deploie : le reseau, les volumes, PostgreSQL, users-service, products-service
# Utilisation :  terraform init  ->  terraform apply  ->  terraform destroy
# Arreter la pile Compose avant (docker compose down) pour eviter les conflits.
# =====================================================================

terraform {
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 3.0"
    }
  }
}

# ---------------- Variables (valeurs dans terraform.tfvars, exclu du depot) ----------------
variable "docker_host" {
  description = "Socket du moteur Docker (Docker Desktop sous Windows)"
  type        = string
  default     = "npipe:////./pipe/docker_engine"
}

variable "postgres_user" {
  type    = string
  default = "admin"
}

variable "postgres_password" {
  type      = string
  sensitive = true
}

variable "postgres_db" {
  type    = string
  default = "usersdb"
}

variable "app_db_user" {
  type    = string
  default = "app_user"
}

variable "app_db_password" {
  type      = string
  sensitive = true
}

variable "allowed_origins" {
  type    = string
  default = "http://localhost:8080,http://localhost:4200"
}

provider "docker" {
  host = var.docker_host
}

locals {
  project_dir = abspath("${path.module}/..")
}

# ---------------- Reseau ----------------
resource "docker_network" "app_network" {
  name = "tf-cloud-network"
}

# ---------------- Volumes ----------------
resource "docker_volume" "pgdata" {
  name = "tf-pgdata"
}

# ---------------- PostgreSQL ----------------
resource "docker_image" "postgres" {
  name         = "postgres:16"
  keep_locally = true
}

resource "docker_container" "postgres" {
  name    = "tf-postgres"
  image   = docker_image.postgres.image_id
  restart = "unless-stopped"

  env = [
    "POSTGRES_USER=${var.postgres_user}",
    "POSTGRES_PASSWORD=${var.postgres_password}",
    "POSTGRES_DB=${var.postgres_db}",
    "APP_DB_USER=${var.app_db_user}",
    "APP_DB_PASSWORD=${var.app_db_password}",
  ]

  networks_advanced {
    name    = docker_network.app_network.name
    aliases = ["postgres"]
  }

  volumes {
    volume_name    = docker_volume.pgdata.name
    container_path = "/var/lib/postgresql/data"
  }

  # Memes scripts d'initialisation que la pile Compose
  volumes {
    host_path      = "${local.project_dir}/init.sql"
    container_path = "/docker-entrypoint-initdb.d/01-init.sql"
    read_only      = true
  }
  volumes {
    host_path      = "${local.project_dir}/products.sql"
    container_path = "/docker-entrypoint-initdb.d/02-products.sql"
    read_only      = true
  }
  volumes {
    host_path      = "${local.project_dir}/orders.sql"
    container_path = "/docker-entrypoint-initdb.d/03-orders.sql"
    read_only      = true
  }
  volumes {
    host_path      = "${local.project_dir}/indexes.sql"
    container_path = "/docker-entrypoint-initdb.d/04-indexes.sql"
    read_only      = true
  }
  volumes {
    host_path      = "${local.project_dir}/03-app-user.sh"
    container_path = "/docker-entrypoint-initdb.d/05-app-user.sh"
    read_only      = true
  }

  healthcheck {
    test     = ["CMD-SHELL", "pg_isready -U ${var.postgres_user} -d ${var.postgres_db}"]
    interval = "5s"
    timeout  = "5s"
    retries  = 10
  }

  # Terraform attend que PostgreSQL soit "healthy" avant de continuer
  wait         = true
  wait_timeout = 120
}

# ---------------- users-service ----------------
resource "docker_image" "users_service" {
  name = "tf-users-service:latest"
  build {
    context = "${local.project_dir}/users-service"
  }
}

resource "docker_container" "users_service" {
  name    = "tf-users-service"
  image   = docker_image.users_service.image_id
  restart = "unless-stopped"

  env = [
    "DB_HOST=postgres",
    "DB_PORT=5432",
    "DB_USER=${var.app_db_user}",
    "DB_PASSWORD=${var.app_db_password}",
    "DB_NAME=${var.postgres_db}",
    "PORT=3000",
    "CACHE_ENABLED=false", # Redis ne fait pas partie du perimetre Terraform demande
    "ALLOWED_ORIGINS=${var.allowed_origins}",
  ]

  networks_advanced {
    name = docker_network.app_network.name
  }

  ports {
    internal = 3000
    external = 3000
  }

  depends_on = [docker_container.postgres]
}

# ---------------- products-service ----------------
resource "docker_image" "products_service" {
  name = "tf-products-service:latest"
  build {
    context = "${local.project_dir}/products-service"
  }
}

resource "docker_container" "products_service" {
  name    = "tf-products-service"
  image   = docker_image.products_service.image_id
  restart = "unless-stopped"

  env = [
    "DB_HOST=postgres",
    "DB_PORT=5432",
    "DB_USER=${var.app_db_user}",
    "DB_PASSWORD=${var.app_db_password}",
    "DB_NAME=${var.postgres_db}",
    "PORT=3002",
    "ALLOWED_ORIGINS=${var.allowed_origins}",
  ]

  networks_advanced {
    name = docker_network.app_network.name
  }

  ports {
    internal = 3002
    external = 3002
  }

  depends_on = [docker_container.postgres]
}

# ---------------- Sorties ----------------
output "users_service_url" {
  value = "http://localhost:3000/users"
}

output "products_service_url" {
  value = "http://localhost:3002/products"
}
