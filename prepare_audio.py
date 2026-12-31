
from pathlib import Path
import json
import hashlib
from datetime import datetime, timezone

# Moeinbon Music - Audio Preparation
# Audio files remain outside the public directory.

PROJECT_DIR = Path(__file__).resolve().parent
AUDIO_DIR = PROJECT_DIR / "Activities" / "audio"
OUTPUT_DIR = PROJECT_DIR / "Activities" / "metadata"

MAX_FILE_SIZE = 25 * 1024 * 1024
ALLOWED_EXTENSIONS = {".mp3"}


def calculate_sha256(file_path):
    digest = hashlib.sha256()

    with file_path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)

    return digest.hexdigest()


def inspect_audio(file_path):
    size = file_path.stat().st_size

    if size == 0:
        return None, "Empty file"

    if size > MAX_FILE_SIZE:
        return None, "File exceeds 25 MB"

    if file_path.suffix.lower() not in ALLOWED_EXTENSIONS:
        return None, "Unsupported extension"

    with file_path.open("rb") as file:
        header = file.read(3)

    is_mp3 = (
        header == b"ID3"
        or (
            len(header) >= 2
            and header[0] == 0xFF
            and (header[1] & 0xE0) == 0xE0
        )
    )

    if not is_mp3:
        return None, "Invalid MP3 signature"

    return {
        "filename": file_path.name,
        "size_bytes": size,
        "sha256": calculate_sha256(file_path),
        "storage_key": file_path.name,
        "status": "ready_for_private_storage"
    }, None


def main():
    print("Moeinbon Music - Audio Preparation")
    print("----------------------------------")

    if not AUDIO_DIR.exists():
        print("Audio folder not found:")
        print(AUDIO_DIR)
        return

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    files = sorted(
        file for file in AUDIO_DIR.rglob("*")
        if file.is_file()
        and file.suffix.lower() in ALLOWED_EXTENSIONS
    )

    records = []
    errors = []

    for file_path in files:
        record, error = inspect_audio(file_path)

        if record:
            records.append(record)
            print(f"[OK] {file_path.name}")
        else:
            errors.append({
                "filename": str(file_path.relative_to(AUDIO_DIR)),
                "error": error
            })
            print(f"[ERROR] {file_path.name}: {error}")

    report = {
        "project": "Moeinbon Music",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source_directory": "Activities/audio",
        "total_found": len(files),
        "ready_count": len(records),
        "error_count": len(errors),
        "songs": records,
        "errors": errors
    }

    report_path = OUTPUT_DIR / "audio_manifest.json"

    report_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2),
        encoding="utf-8"
    )

    print("----------------------------------")
    print(f"Found: {len(files)}")
    print(f"Ready: {len(records)}")
    print(f"Errors: {len(errors)}")
    print(f"Report: {report_path}")


if __name__ == "__main__":
    main()
