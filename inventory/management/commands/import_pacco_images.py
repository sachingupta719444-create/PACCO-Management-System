"""Attach the images in PACCO-Images.zip to existing machines and spare parts."""
import io
import os
import re
import zipfile
from pathlib import Path, PurePosixPath

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError
from django.utils.text import get_valid_filename
from PIL import Image

from inventory.models import Machine, Product

MACHINE_KEYS = ("900", "770")


class Command(BaseCommand):
    help = "Link product and machine images. Dry run unless --commit is given."

    def add_arguments(self, parser):
        parser.add_argument("--archive", default=str(Path(settings.BASE_DIR) / "PACCO-Images.zip"))
        parser.add_argument("--commit", action="store_true", help="Write the changes.")
        parser.add_argument("--backup-file", help="Verified database backup; required with --commit.")
        parser.add_argument("--overwrite", action="store_true", help="Replace existing assignments.")

    def handle(self, *args, **options):
        commit = options["commit"]
        if commit:
            backup = Path(options["backup_file"] or "")
            if not backup.is_file() or backup.stat().st_size == 0:
                raise CommandError("--commit requires --backup-file pointing to a non-empty backup.")
            if os.environ.get("RAILWAY_SERVICE_ID") and not os.environ.get("RAILWAY_VOLUME_MOUNT_PATH"):
                raise CommandError("No Railway volume is attached; images would be lost on redeploy.")

        counts = {"linked": 0, "skipped": 0, "failed": 0}
        machines = list(Machine.objects.all())
        seen = set()

        with zipfile.ZipFile(options["archive"]) as archive:
            for entry in sorted(archive.namelist()):
                path = PurePosixPath(entry)
                if entry.endswith("/") or path.parent.name not in ("products", "machines"):
                    continue

                if path.parent.name == "products":
                    match = re.search(r"PAC-\d{3}", path.name)
                    label = match.group() if match else path.name
                    found = list(Product.objects.filter(sku__iexact=label)) if match else []
                else:
                    key = next((k for k in MACHINE_KEYS if f"FR{k}" in path.name), None)
                    pattern = re.compile(rf"FR[\s_-]?{key}(?!\d)", re.IGNORECASE)
                    label = f"FR-{key}" if key else path.name
                    found = [m for m in machines if key and pattern.search(f"{m.code} | {m.name}")]

                if len(found) != 1 or (found[0]._meta.label, found[0].pk) in seen:
                    self.report(counts, "failed", label, f"{len(found)} matching records or duplicate file")
                    continue
                item = found[0]
                seen.add((item._meta.label, item.pk))

                data = archive.read(entry)
                with Image.open(io.BytesIO(data)) as image:
                    image.verify()

                filename = get_valid_filename(path.name)
                target = item.image.field.generate_filename(item, filename)
                current = item.image.name if item.image else ""
                missing = bool(current) and not item.image.storage.exists(current)
                # A lost copy of this same image may be restored without --overwrite.
                if current and not options["overwrite"] and not (missing and current == target):
                    note = "assigned but file is missing" if missing else "already has an image"
                    self.report(counts, "skipped", label, f"{item.name}: {note}")
                    continue

                if commit:
                    storage = item.image.storage
                    if storage.exists(target):
                        with storage.open(target) as stored:
                            same = stored.read() == data
                    else:
                        same = False
                    name = target if same else storage.save(target, ContentFile(data))
                    # update() changes only the image column.
                    type(item).objects.filter(pk=item.pk).update(image=name)
                self.report(counts, "linked", label, f"{item.name} <- {path.name}")

        mode = "COMMITTED" if commit else "DRY RUN (nothing changed)"
        self.stdout.write(f"{mode}: " + ", ".join(f"{k}={v}" for k, v in counts.items()))

    def report(self, counts, status, label, detail):
        counts[status] += 1
        self.stdout.write(f"{status.upper():8}{label}  {detail}")
