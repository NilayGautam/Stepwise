variable "azure_subscription_id" {
  type        = string
  description = "Azure subscription that hosts Stepwise."
}

variable "location" {
  type        = string
  default     = "centralus"
  description = "Azure region for every Azure resource."
}

variable "name" {
  type        = string
  default     = "stepwise"
  description = "Prefix for resource names."
}

variable "cloudflare_api_token" {
  type      = string
  sensitive = true
}

variable "cloudflare_account_id" {
  type = string
}

variable "cloudflare_zone_id" {
  type        = string
  description = "Zone id of nilaygautam.com."
}

variable "app_hostname" {
  type        = string
  default     = "stepwise.nilaygautam.com"
  description = "Public hostname of the web app."
}

variable "engine_image" {
  type        = string
  description = "Engine container image, e.g. ghcr.io/<owner>/stepwise-engine:<sha>."
}

variable "anthropic_api_key" {
  type        = string
  sensitive   = true
  description = "Stepwise's own key, used for the free hosted allowance."
}

variable "engine_shared_secret" {
  type        = string
  sensitive   = true
  description = "HMAC secret shared by the web app and the engine (at least 32 characters)."
}

variable "db_allowed_ipv4_ranges" {
  type        = list(string)
  description = "CIDR ranges allowed to reach Postgres: Cloudflare's published ranges, for Hyperdrive."
  # https://www.cloudflare.com/ips-v4
  default = [
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
    "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
    "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
    "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  ]
}
