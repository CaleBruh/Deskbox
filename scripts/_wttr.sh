#!/bin/zsh
# Shared wttr.in cache, sourced by both weather.sh and forecast.sh so the two
# panels render from one fetch instead of hitting the API twice per cycle.

# The place to show the weather for. It is read from a small file of your
# own, so that it is not part of the code:
#   ~/Library/Application Support/Deskbox/weather-place.txt
# holding one line such as "Paris" or "Lyon,France". With no such file,
# wttr.in picks a place from your internet address.
# Only letters, digits, spaces, commas, dots and dashes are kept, because
# the place goes into a web address.
WTTR_PLACE_FILE="$HOME/Library/Application Support/Deskbox/weather-place.txt"
WTTR_LOCATION=""
[[ -r $WTTR_PLACE_FILE ]] && WTTR_LOCATION=$(head -1 "$WTTR_PLACE_FILE" | LC_ALL=C tr -cd 'A-Za-z0-9 ,._-' | tr ' ' '+')
WTTR_CACHE=${TMPDIR:-/tmp}/geeklet-wttr.json
WTTR_MAXAGE=900   # wttr.in rate-limits; 15 min is plenty for a forecast

# Refresh only when stale. A failed fetch leaves the previous cache in place,
# so the geeklet shows slightly old data rather than blanking.
wttr_fetch() {
  [[ -f $WTTR_CACHE ]] && \
    (( $(date +%s) - $(stat -f %m "$WTTR_CACHE") <= WTTR_MAXAGE )) && return 0

  local tmp=$(mktemp)
  if curl -sf --max-time 8 "https://wttr.in/${WTTR_LOCATION}?format=j1" -o "$tmp" 2>/dev/null \
     && [[ -s $tmp ]] && jq -e . "$tmp" >/dev/null 2>&1; then
    mv "$tmp" "$WTTR_CACHE"
  else
    rm -f "$tmp"
  fi
  [[ -s $WTTR_CACHE ]]
}
