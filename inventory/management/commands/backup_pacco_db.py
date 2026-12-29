import os
import shutil
import subprocess
from datetime import datetime
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Create a read-only MySQL dump before a PACCO inventory import."

    def add_arguments(self, parser):
        parser.add_argument("--output", help="Optional .sql destination. Defaults to BASE_DIR/backups/.")
        parser.add_argument("--mysqldump", default=os.environ.get("PACCO_MYSQLDUMP", "mysqldump"))

    def handle(self, *args, **options):
        database = settings.DATABASES["default"]
        if database["ENGINE"] != "django.db.backends.mysql":
            raise CommandError("This command only supports the configured MySQL database.")

        executable = shutil.which(options["mysqldump"]) or options["mysqldump"]
        backup_dir = Path(settings.BASE_DIR) / "backups"
        filename = f"{database['NAME']}_{datetime.now():%Y%m%d_%H%M%S}.sql"
        output = Path(options["output"]).expanduser() if options["output"] else backup_dir / filename
        output = output.resolve()
        if output.exists():
            raise CommandError(f"Refusing to overwrite an existing backup: {output}")
        output.parent.mkdir(parents=True, exist_ok=True)

        command = [
            executable,
            "--single-transaction",
            "--skip-lock-tables",
            "--routines",
            "--events",
            "--no-tablespaces",
            "--default-character-set=utf8mb4",
            "--host", database["HOST"],
            "--port", str(database["PORT"]),
            "--user", database["USER"],
            "--databases", database["NAME"],
        ]
        environment = os.environ.copy()
        if database["PASSWORD"]:
            environment["MYSQL_PWD"] = database["PASSWORD"]

        self.stdout.write("Creating MySQL backup (password is not displayed)...")
        try:
            with output.open("xb") as backup_file:
                result = subprocess.run(command, stdout=backup_file, stderr=subprocess.PIPE, text=True, env=environment)
        except FileNotFoundError as error:
            raise CommandError("mysqldump was not found. Set PACCO_MYSQLDUMP to its full path.") from error

        if result.returncode:
            output.unlink(missing_ok=True)
            raise CommandError(result.stderr.strip() or "mysqldump failed; no backup file was kept.")
        if output.stat().st_size == 0:
            output.unlink(missing_ok=True)
            raise CommandError("mysqldump produced an empty file; no backup file was kept.")

        self.stdout.write(self.style.SUCCESS(f"Backup succeeded: {output}"))
