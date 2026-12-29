import logging

from whitenoise.storage import CompressedManifestStaticFilesStorage

logger = logging.getLogger(__name__)


class PACCOStaticFilesStorage(CompressedManifestStaticFilesStorage):
    """Keep pages working when a template names a missing static file."""

    def stored_name(self, name):
        try:
            return super().stored_name(name)
        except ValueError:
            # Third-party packages refer to some optional files; only ours matter.
            if name.startswith("inventory/"):
                logger.warning("Missing static file: %s", name)
            return name
