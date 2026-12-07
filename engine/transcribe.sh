#!/usr/bin/env bash
# Usage: engine/transcribe.sh <out-prefix> <audio> [<audio part 2> ...]
# Writes <out-prefix>.raw.json (Scribe response) and <out-prefix>_transcript.md (timestamped transcript, never edited).
# LANGUAGE (ISO 639-3, e.g. eng) is optional: unset, Scribe detects the language. HEADER is the title word
# (default Source; a subject written in another language may set its own).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
source "$root/.env"

prefix="${1:-}"
(( $# > 1 )) || { echo "usage: $0 <out-prefix> <audio> [<part2> ...]" >&2; exit 1; }
shift
parts=("$@")
# Scribe bills every run.
if [[ -e "$prefix.raw.json" ]]; then
  echo "$prefix.raw.json exists; refusing to transcribe again" >&2
  exit 1
fi

# Mono 16 kHz Opus keeps uploads around 15 MB per hour without hurting accuracy.
base="$(mktemp -t transcribe)"
audio="$base.ogg"
trap 'rm -f "$base" "$audio" "${prefix}_transcript.md.tmp"' EXIT
mkdir -p "$(dirname "$prefix")"
inputs=() filters="" labels=""
for i in "${!parts[@]}"; do
  inputs+=(-i "${parts[$i]}")
  filters+="[$i:a]aresample=16000,aformat=channel_layouts=mono[a$i];"
  labels+="[a$i]"
done
ffmpeg -v error -y "${inputs[@]}" -filter_complex "${filters}${labels}concat=n=${#parts[@]}:v=0:a=1[out]" \
  -map "[out]" -c:a libopus -b:a 32k "$audio"

start=$(date +%s)
curl -sS --fail-with-body --max-time 3600 https://api.elevenlabs.io/v1/speech-to-text \
  -H "xi-api-key: $ELEVENLABS_API_KEY" \
  -F model_id=scribe_v3 \
  ${LANGUAGE:+-F language_code="$LANGUAGE"} \
  -F diarize=true \
  -F tag_audio_events=true \
  -F timestamps_granularity=word \
  -F "file=@$audio" \
  -o "$prefix.raw.json" || { cat "$prefix.raw.json" >&2; rm -f "$prefix.raw.json"; exit 1; }
echo "Transcribed in $(( $(date +%s) - start ))s"

{
  echo "# ${HEADER:-Source}: $(basename "$prefix")"
  echo
  echo "Transcription of $(printf '`%s` ' "${parts[@]##*/}")by ElevenLabs Scribe v3, $(date +%F). Paragraphs start with \`[h:mm:ss] speaker:\`."
  echo
  python3 "$root/engine/format_transcript.py" "$prefix.raw.json"
} > "${prefix}_transcript.md.tmp"
mv "${prefix}_transcript.md.tmp" "${prefix}_transcript.md"
echo "${prefix}_transcript.md"
