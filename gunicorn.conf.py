# Gunicorn loads this file automatically from the project directory.
workers = 2
timeout = 60

# Startup and error messages go to stdout, so Railway labels them correctly.
errorlog = "-"
logconfig_dict = {
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "generic",
            "stream": "ext://sys.stdout",
        },
        "error_console": {
            "class": "logging.StreamHandler",
            "formatter": "generic",
            "stream": "ext://sys.stdout",
        },
    },
    "loggers": {
        "gunicorn.error": {
            "handlers": ["error_console"],
            "level": "INFO",
            "propagate": False,
        },
        # Railway already records every request in its HTTP logs.
        "gunicorn.access": {"handlers": [], "propagate": False},
    },
}
