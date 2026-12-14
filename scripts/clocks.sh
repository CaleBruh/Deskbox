#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

# Matches the macOS World Clock widget: offsets are relative to local time,
# not UTC, so a city reads as so many hours ahead of or behind where you are.
ZONES=(
  "Cupertino:America/Los_Angeles"
  "New York:America/New_York"
  "London:Europe/London"
  "Paris:Europe/Paris"
  "Singapore:Asia/Singapore"
  "Tokyo:Asia/Tokyo"
  "Sydney:Australia/Sydney"
  "UTC:UTC"
)

# date +%z gives +HHMM; convert to minutes so half-hour zones stay correct.
# Called with no argument it reports the local offset — do NOT pass `date +%Z`,
# which yields an abbreviation like "CST" that TZ cannot resolve (silently UTC).
offset_min() {
  local s
  if (( $# )); then s=$(TZ=$1 date +%z); else s=$(date +%z); fi
  print $(( ${s:0:1}1 * (10#${s:1:2} * 60 + 10#${s:3:2}) ))
}

local_min=$(offset_min)

label_value 'world clocks' "$(date '+%H:%M')  local"
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

for entry in $ZONES; do
  city=${entry%%:*}; zone=${entry#*:}
  delta=$(( ($(offset_min "$zone") - local_min) / 60 ))
  (( delta >= 0 )) && sign="+$delta" || sign="$delta"
  printf '  %-14s %s %s %6sh\n' \
    "$city" "$(TZ=$zone date '+%H:%M')" "$(TZ=$zone date '+%a')" "$sign"
done
