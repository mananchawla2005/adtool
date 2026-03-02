import base64
import json
import mimetypes
import os
import time
from pathlib import Path

import google.generativeai as genai
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()

GEMINI_API_KEY = os.environ["GEMINI_API_KEY"]
MODEL = os.getenv("GEMINI_MODEL", "gemini-3-pro-preview")

GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"

# OpenAI-compat client for image analysis
_openai_client = OpenAI(api_key=GEMINI_API_KEY, base_url=GEMINI_BASE_URL)

# google-generativeai client for video (Files API)
genai.configure(api_key=GEMINI_API_KEY)
_genai_model = genai.GenerativeModel(MODEL)

ANALYSIS_SCHEMA = """{
  "ad_type": "<one of: static_image | animated_gif | video | playable | ugc_style>",
  "ad_format": "<one of: portrait | landscape | square>",
  "creative_concept": "<2-3 sentence description of what the ad shows and its core concept>",
  "cta": {
    "text": "<exact CTA button/text visible>",
    "type": "<one of: app_install | visit_website | learn_more | play_now | sign_up | buy_now | watch_more | other>",
    "placement": "<where it appears: bottom_banner | overlay | end_card | persistent | throughout>",
    "timestamps": ["<MM:SS>", "..."]
  },
  "aesthetic": {
    "color_palette": ["<dominant hex or color name>", "..."],
    "color_scheme": "<one of: dark | vibrant | neon | pastel | monochrome | warm | cool>",
    "visual_style": "<one of: realistic_3d | cartoon | pixel_art | hand_drawn | minimalist | hyper_realistic | anime>",
    "motion_style": "<one of: fast_paced | slow_cinematic | looping | static | dynamic_cuts | smooth>",
    "mood": "<one of: exciting | intense | casual | fun | dramatic | mysterious | inspirational>",
    "visual_effects": ["<list any: particle effects, speed lines, glow, explosions, etc.>"],
    "typography_style": "<description of font style used in text overlays>",
    "composition_notes": "<brief description of layout and visual hierarchy>"
  },
  "music_audio": {
    "present": <true | false>,
    "genre": "<e.g. electronic, orchestral, hip-hop, rock, chiptune, pop, none>",
    "tempo": "<one of: fast | medium | slow>",
    "energy": "<one of: high | medium | low>",
    "mood": "<e.g. energetic, dramatic, playful, tense, uplifting>",
    "sound_effects": ["<list notable sfx: coin collect, sword clash, explosion, etc.>"],
    "voice_over": <true | false>,
    "voice_over_content": "<transcription if present, otherwise null>"
  },
  "gameplay_shown": <true | false>,
  "gameplay_description": "<what gameplay mechanics or features are highlighted>",
  "hook_strategy": "<how does the ad grab attention in the first 3 seconds>",
  "narrative_structure": "<describe the story arc or sequence: problem-solution, gameplay reveal, etc.>",
  "target_audience": "<inferred audience: casual gamers | hardcore gamers | puzzle lovers | RPG fans | age group, etc.>",
  "key_messages": ["<main selling points conveyed>"],
  "platform_optimized_for": "<one of: TikTok | YouTube | Meta/Instagram | Snapchat | general>",
  "overall_rating": {
    "creativity": <1-10>,
    "clarity": <1-10>,
    "engagement_potential": <1-10>
  },
  "summary": "<3-4 sentence executive summary of the ad creative and its strategy>",
  "key_moments": [
    {
      "timestamp": "<MM:SS>",
      "type": "<one of: hook_open | hook_end | gameplay_reveal | tension_peak | reward_moment | social_proof | feature_highlight | cta_first | cta_repeat | end_card | transition | emotional_peak>",
      "label": "<short title for this moment, e.g. 'Hook Opens', 'Gameplay Drops', 'Big Win Reward'>",
      "description": "<1 sentence explaining what happens at this exact moment and why it matters>"
    }
  ]
}"""

ANALYSIS_PROMPT = f"""You are an expert gaming app ad creative analyst. Analyze this gaming ad creative in detail.

You MUST respond with ONLY valid JSON matching this exact schema (no markdown, no explanation):

{ANALYSIS_SCHEMA}

Important instructions:
- The ad creative may be in ANY language (Chinese, Hindi, Portuguese, Spanish, Arabic, etc.) — regardless of the language used in the ad, ALL fields in your JSON response MUST be written in English only. Translate any on-screen text, CTAs, voice-over content, and key messages into English.
- For videos: identify the EXACT timestamps (MM:SS format) when CTAs appear on screen
- For timestamps field: include every moment a CTA button/text appears, even briefly
- If music/audio cannot be determined from the input, set music_audio.present to false
- Be specific about visual effects, color palette, and style — this is for competitive ad intelligence
- Analyze this as a gaming app advertisement specifically
- For videos: populate key_moments with 5-12 significant moments across the full video duration. Cover the complete arc — do NOT cluster all timestamps at the start. Use these moment types where they apply:
    • hook_open — the very first frame/scene that grabs attention
    • hook_end — when the opening hook concludes and the main content begins
    • gameplay_reveal — first time actual gameplay footage is shown
    • tension_peak — highest tension/drama/conflict moment in the ad
    • reward_moment — a big win, loot drop, level-up, or satisfying payoff shown
    • social_proof — ratings, player count, awards, or user testimonials shown
    • feature_highlight — a specific game feature or mechanic is demonstrated
    • cta_first — the very first time a CTA button/text appears on screen
    • cta_repeat — subsequent CTA appearances
    • end_card — final screen with app store button or branding
    • transition — a significant scene or style transition
    • emotional_peak — the moment of strongest emotional impact (excitement, fear, joy, awe)
- For images: key_moments should be an empty array []
"""


def _is_video(mime_type: str) -> bool:
    return mime_type.startswith("video/")


def _encode_image_base64(file_path: str) -> tuple[str, str]:
    """Returns (base64_data, mime_type)."""
    path = Path(file_path)
    mime_type, _ = mimetypes.guess_type(str(path))
    if not mime_type:
        mime_type = "image/jpeg"
    with open(file_path, "rb") as f:
        data = base64.b64encode(f.read()).decode("utf-8")
    return data, mime_type


def _upload_video_to_gemini(file_path: str, mime_type: str) -> genai.types.File:
    """Upload video to Gemini Files API and wait for processing."""
    print(f"[analyzer] Uploading video to Gemini Files API: {file_path}")
    uploaded = genai.upload_file(path=file_path, mime_type=mime_type)
    print(f"[analyzer] Upload complete, file name: {uploaded.name}, state: {uploaded.state.name}")

    # Poll until ACTIVE
    max_wait = 300  # 5 minutes
    elapsed = 0
    while uploaded.state.name == "PROCESSING" and elapsed < max_wait:
        time.sleep(5)
        elapsed += 5
        uploaded = genai.get_file(uploaded.name)
        print(f"[analyzer] Video processing... state={uploaded.state.name} ({elapsed}s)")

    if uploaded.state.name != "ACTIVE":
        raise RuntimeError(f"Video processing failed with state: {uploaded.state.name}")

    print("[analyzer] Video ready for analysis.")
    return uploaded


def _parse_json_response(raw: str) -> dict:
    """Extract and parse JSON from model response, handling markdown fences."""
    text = raw.strip()
    # Strip markdown code fences if present
    if text.startswith("```"):
        lines = text.split("\n")
        # Remove first and last fence lines
        start = 1
        end = len(lines) - 1
        if lines[0].startswith("```json"):
            start = 1
        if lines[-1].strip() == "```":
            end = len(lines) - 1
        text = "\n".join(lines[start:end])
    return json.loads(text)


def analyze_image(file_path: str) -> dict:
    """Analyze an image creative using Gemini via OpenAI-compat API."""
    b64, mime_type = _encode_image_base64(file_path)

    response = _openai_client.chat.completions.create(
        model=MODEL,
        messages=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:{mime_type};base64,{b64}"
                        },
                    },
                    {
                        "type": "text",
                        "text": ANALYSIS_PROMPT,
                    },
                ],
            }
        ],
        max_tokens=4096,
    )

    raw = response.choices[0].message.content
    result = _parse_json_response(raw)
    # Ensure timestamps is empty list for images
    if "cta" in result and "timestamps" not in result["cta"]:
        result["cta"]["timestamps"] = []
    return result


def analyze_video(file_path: str) -> dict:
    """Analyze a video creative using Gemini native Files API."""
    mime_type, _ = mimetypes.guess_type(file_path)
    if not mime_type:
        mime_type = "video/mp4"

    uploaded_file = _upload_video_to_gemini(file_path, mime_type)

    response = _genai_model.generate_content(
        [uploaded_file, ANALYSIS_PROMPT],
        generation_config=genai.types.GenerationConfig(
            max_output_tokens=4096,
            temperature=0.1,
        ),
    )

    raw = response.text
    result = _parse_json_response(raw)

    # Cleanup uploaded file (best effort)
    try:
        genai.delete_file(uploaded_file.name)
    except Exception:
        pass

    return result


def analyze_creative(file_path: str) -> dict:
    """Main entry point: detect type and route to correct analyzer."""
    mime_type, _ = mimetypes.guess_type(file_path)
    if not mime_type:
        # Guess from extension
        ext = Path(file_path).suffix.lower()
        video_exts = {".mp4", ".mov", ".avi", ".mkv", ".webm", ".m4v", ".flv"}
        mime_type = "video/mp4" if ext in video_exts else "image/jpeg"

    if _is_video(mime_type):
        return analyze_video(file_path)
    else:
        return analyze_image(file_path)
