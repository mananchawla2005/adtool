import asyncio
import base64
import os
import subprocess
import uuid
from pathlib import Path

import aiofiles
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from analyzer import analyze_creative

app = FastAPI(title="AdLens - Gaming Ad Analyzer")

UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)

ALLOWED_MIME_PREFIXES = ("image/", "video/")
MAX_FILE_SIZE = 200 * 1024 * 1024  # 200 MB

# Maps session_id -> saved video path (kept for frame extraction)
_video_sessions: dict[str, Path] = {}

app.mount("/static", StaticFiles(directory="static"), name="static")


@app.get("/")
async def serve_index():
    return FileResponse("static/index.html")


@app.post("/api/analyze")
async def analyze_endpoint(file: UploadFile = File(...)):
    # Validate mime type
    mime = file.content_type or ""
    if not any(mime.startswith(p) for p in ALLOWED_MIME_PREFIXES):
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type: {mime}. Please upload an image or video.",
        )

    is_video = mime.startswith("video/")
    ext = Path(file.filename).suffix if file.filename else ".bin"
    session_id = uuid.uuid4().hex
    unique_name = f"{session_id}{ext}"
    save_path = UPLOAD_DIR / unique_name

    try:
        async with aiofiles.open(save_path, "wb") as out:
            total = 0
            while chunk := await file.read(1024 * 1024):
                total += len(chunk)
                if total > MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=413,
                        detail="File too large. Maximum size is 200 MB.",
                    )
                await out.write(chunk)

        # Run analysis
        result = analyze_creative(str(save_path))
        result["_meta"] = {
            "filename": file.filename,
            "mime_type": mime,
            "file_type": "video" if is_video else "image",
            "session_id": session_id if is_video else None,
        }

        # Keep video file alive for frame extraction; delete images immediately
        if is_video:
            _video_sessions[session_id] = save_path
            # Schedule cleanup after 30 minutes
            asyncio.create_task(_cleanup_session(session_id, delay=1800))
        else:
            os.remove(save_path)

        return JSONResponse(content=result)

    except HTTPException:
        raise
    except Exception as e:
        if save_path.exists():
            try:
                os.remove(save_path)
            except Exception:
                pass
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/frame/{session_id}")
async def get_frame(session_id: str, t: str):
    """
    Extract a single frame from a video at timestamp t (MM:SS or seconds).
    Returns { "frame": "<base64 jpeg>" }
    """
    video_path = _video_sessions.get(session_id)
    if not video_path or not video_path.exists():
        raise HTTPException(status_code=404, detail="Session not found or expired.")

    # Validate timestamp format (MM:SS or plain seconds)
    ts = _parse_timestamp(t)
    if ts is None:
        raise HTTPException(status_code=400, detail=f"Invalid timestamp: {t}")

    frame_bytes = await asyncio.get_event_loop().run_in_executor(
        None, _extract_frame, str(video_path), ts
    )

    b64 = base64.b64encode(frame_bytes).decode("utf-8")
    return JSONResponse(content={"frame": b64, "timestamp": t})


def _parse_timestamp(t: str) -> float | None:
    """Convert MM:SS or SS.ss string to float seconds. Returns None if invalid."""
    t = t.strip()
    try:
        if ":" in t:
            parts = t.split(":")
            if len(parts) == 2:
                return int(parts[0]) * 60 + float(parts[1])
            if len(parts) == 3:
                return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
        return float(t)
    except (ValueError, IndexError):
        return None


def _extract_frame(video_path: str, seconds: float) -> bytes:
    """Use ffmpeg to extract one frame at the given second offset. Returns JPEG bytes."""
    cmd = [
        "ffmpeg",
        "-ss", str(seconds),
        "-i", video_path,
        "-vframes", "1",
        "-f", "image2",
        "-vcodec", "mjpeg",
        "-q:v", "3",        # quality 1-31, lower = better
        "pipe:1",
    ]
    result = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=30,
    )
    if result.returncode != 0 or not result.stdout:
        stderr = result.stderr.decode("utf-8", errors="replace")
        raise RuntimeError(f"ffmpeg failed: {stderr[-300:]}")
    return result.stdout


async def _cleanup_session(session_id: str, delay: int):
    await asyncio.sleep(delay)
    path = _video_sessions.pop(session_id, None)
    if path and path.exists():
        try:
            os.remove(path)
        except Exception:
            pass


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
