#!/bin/sh
# Writes two 1080p60 H.264 GoPro-style chapter files (one recording, clip 0042) into
# $CLIPPER_LIBRARY/raw (default ~/Clipper/raw). Each frame carries its file-relative timecode,
# its frame number, and that frame number as a 16-bit barcode (MSB left, white = 1) that
# scripts/verify-scrub.mjs reads back from the browser to prove frame accuracy.
set -eu

FFMPEG="${FFMPEG:-ffmpeg}"
RAW="${CLIPPER_LIBRARY:-$HOME/Clipper}/raw"
FONT="${FONT:-/System/Library/Fonts/Menlo.ttc}"
mkdir -p "$RAW"

barcode="drawbox=x=16:y=968:w=724:h=96:color=black:t=fill"
k=15
while [ "$k" -ge 0 ]; do
	x=$((24 + (15 - k) * 44))
	barcode="$barcode,drawbox=x=$x:y=980:w=40:h=72:color=white:t=fill:enable='eq(mod(floor(n/$((1 << k))),2),1)'"
	k=$((k - 1))
done

make_chapter() {
	name=$1 seconds=$2 created=$3 label=$4
	out="$RAW/$name"
	if [ -e "$out" ]; then
		echo "exists: $out"
		return
	fi
	"$FFMPEG" -hide_banner -loglevel error -y \
		-f lavfi -i "testsrc2=size=1920x1080:rate=60:duration=$seconds" \
		-f lavfi -i "sine=frequency=440:sample_rate=48000:duration=$seconds" \
		-vf "drawtext=fontfile=$FONT:timecode='00\:00\:00\:00':rate=60:fontsize=120:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=16:x=40:y=40,drawtext=fontfile=$FONT:text='frame %{frame_num}  $label':fontsize=64:fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=12:x=40:y=210,$barcode" \
		-c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p -g 60 -bf 2 \
		-c:a aac -b:a 128k -ac 2 \
		-metadata creation_time="$created" -movflags +faststart \
		"$out"
	echo "wrote: $out"
}

make_chapter GX010042.MP4 75 2026-12-06T18:00:00.000000Z "GX01 clip 0042"
make_chapter GX020042.MP4 62 2026-12-06T18:01:15.000000Z "GX02 clip 0042"
