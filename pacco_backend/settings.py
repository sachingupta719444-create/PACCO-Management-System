
from pathlib import Path
import os
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent


# ==========================================
# DJANGO SECURITY CONFIGURATION
# ==========================================

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY")

if not SECRET_KEY:
    raise ImproperlyConfigured(
        "DJANGO_SECRET_KEY is not configured. "
        "Set it in the environment before starting Django."
    )

DEBUG = os.environ.get("DJANGO_DEBUG", "0") == "1"

ALLOWED_HOSTS = [
    "127.0.0.1",
    "localhost",
    "testserver",
    "pacco-management-system.up.railway.app",
    "10.74.82.28",
    "representatives-moderators-together-generate.trycloudflare.com",
]

# ==========================================
# CLOUDFLARE HTTPS CONFIGURATION
# ==========================================

CSRF_TRUSTED_ORIGINS = [
    "https://representatives-moderators-together-generate.trycloudflare.com",
    "https://pacco-management-system.up.railway.app",
]

# Allow Railway's generated HTTPS domain
RAILWAY_PUBLIC_DOMAIN = os.environ.get("RAILWAY_PUBLIC_DOMAIN")

if RAILWAY_PUBLIC_DOMAIN:
    ALLOWED_HOSTS.append(RAILWAY_PUBLIC_DOMAIN)
    # Host header used by Railway deployment health checks.
    ALLOWED_HOSTS.append("healthcheck.railway.app")
    CSRF_TRUSTED_ORIGINS.append(
        f"https://{RAILWAY_PUBLIC_DOMAIN}"
    )

# Trust the original HTTPS protocol forwarded by Cloudflare.
SECURE_PROXY_SSL_HEADER = (
    "HTTP_X_FORWARDED_PROTO",
    "https",
)

# Use secure cookies when DEBUG is disabled.
if not DEBUG:
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = 60 * 60 * 24 * 30
# ==========================================
# CORS CONFIGURATION
# ==========================================

CORS_ALLOWED_ORIGINS = {
    origin.strip()
    for origin in os.environ.get(
        "PACCO_CORS_ALLOWED_ORIGINS",
        "http://127.0.0.1:8000,"
        "http://localhost:8000,"
        "http://127.0.0.1:5500,"
        "http://localhost:5500",
    ).split(",")
    if origin.strip()
}


# ==========================================
# INSTALLED APPLICATIONS
# ==========================================

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "inventory",
]


# ==========================================
# MIDDLEWARE
# ==========================================

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "pacco_backend.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]


# ==========================================
# URL AND TEMPLATE CONFIGURATION
# ==========================================

ROOT_URLCONF = "pacco_backend.urls"

TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [],
    "APP_DIRS": True,
    "OPTIONS": {
        "context_processors": [
            "django.template.context_processors.request",
            "django.contrib.auth.context_processors.auth",
            "django.contrib.messages.context_processors.messages",
        ],
    },
}]

WSGI_APPLICATION = "pacco_backend.wsgi.application"
ASGI_APPLICATION = "pacco_backend.asgi.application"


# ==========================================
# MYSQL DATABASE CONFIGURATION
# ==========================================

db_engine = os.environ.get(
    "PACCO_DB_ENGINE",
    "django.db.backends.mysql"
)

db_options = (
    {"charset": "utf8mb4"}
    if db_engine == "django.db.backends.mysql"
    else {}
)

DATABASES = {
    "default": {
        "ENGINE": db_engine,
        "NAME": os.environ.get(
            "PACCO_DB_NAME",
            "pacco_inventory_django"
        ),
        "USER": os.environ.get("PACCO_DB_USER", "root"),
        "PASSWORD": os.environ.get("PACCO_DB_PASSWORD", ""),
        "HOST": os.environ.get("PACCO_DB_HOST", "127.0.0.1"),
        "PORT": os.environ.get("PACCO_DB_PORT", "3306"),
        "OPTIONS": db_options,
    }
}


# ==========================================
# PASSWORD VALIDATION
# ==========================================

AUTH_PASSWORD_VALIDATORS = []


# ==========================================
# LANGUAGE AND TIME ZONE
# ==========================================

LANGUAGE_CODE = "en-in"

TIME_ZONE = "Asia/Kolkata"

USE_I18N = True
USE_TZ = True


# ==========================================
# STATIC FILES
# ==========================================

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "pacco_backend.storage.PACCOStaticFilesStorage",
    },
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
# ==========================================
# DJANGO REST FRAMEWORK
# ==========================================

REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
    ],
}


# ==========================================
# LOGIN CONFIGURATION
# ==========================================

LOGIN_URL = "/login/"
LOGIN_REDIRECT_URL = "/"
LOGOUT_REDIRECT_URL = "/login/"


# ==========================================
# SESSION SETTINGS
# ==========================================

SESSION_EXPIRE_AT_BROWSER_CLOSE = True
SESSION_COOKIE_AGE = 600
SESSION_SAVE_EVERY_REQUEST = True


# ==========================================
# MEDIA SETTINGS FOR SPARE-PART IMAGES
# ==========================================

MEDIA_URL = "/media/"
# A Railway volume, when attached, keeps uploaded images across deployments.
MEDIA_ROOT = (
    os.environ.get("RAILWAY_VOLUME_MOUNT_PATH")
    or BASE_DIR / "media"
)


# ==========================================
# LOGGING
# ==========================================

# Print errors to the console so they appear in Railway logs.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {
        "console": {"class": "logging.StreamHandler"},
    },
    "root": {"handlers": ["console"], "level": "WARNING"},
    "loggers": {
        "django": {
            "handlers": ["console"],
            "level": "INFO",
            "propagate": False,
        },
    },
}


# ==========================================
# BREVO SMTP EMAIL CONFIGURATION
# ==========================================

EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"

EMAIL_HOST = "smtp-relay.brevo.com"
EMAIL_PORT = 587

EMAIL_USE_TLS = True
EMAIL_USE_SSL = False

EMAIL_HOST_USER = os.environ.get(
    "EMAIL_HOST_USER",
    "ca965b001@smtp-brevo.com"
)

EMAIL_HOST_PASSWORD = os.environ.get(
    "EMAIL_HOST_PASSWORD",
    ""
)

DEFAULT_FROM_EMAIL = os.environ.get(
    "DEFAULT_FROM_EMAIL",
    "sachingupta719444@gmail.com"
)

EMAIL_TIMEOUT = 20
