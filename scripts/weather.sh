#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

source "${0:A:h}/_wttr.sh"
wttr_fetch
LOCATION=$WTTR_LOCATION
CACHE=$WTTR_CACHE

if [[ ! -s $CACHE ]]; then
  label_value 'weather' 'unavailable'
  exit 0
fi

# @tsv keeps the multi-word description in one field; splitting on spaces does not.
IFS=$'\t' read -r temp feels hum wind desc <<<"$(jq -r '.current_condition[0]
  | [.temp_F, .FeelsLikeF, .humidity, .windspeedKmph, .weatherDesc[0].value]
  | @tsv' "$CACHE")"

# With no place of your own set, show the name wttr.in chose.
[[ -z $LOCATION ]] && LOCATION=$(jq -r '.nearest_area[0].areaName[0].value // "weather"' "$WTTR_CACHE" 2>/dev/null)
LOCATION=${LOCATION//+/ }
label_value "${LOCATION//,/, }" "${temp}°F"
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"
label_value "$desc" "feels ${feels}°F"
label_value 'humidity' "${hum}%   wind ${wind}km/h"
print -- ''

# wttr gives 3-hourly slots per day as HHMM ("0", "300" ... "2100"). Flatten
# today+tomorrow, drop slots already past, and show the next six.
now=$(date '+%Y-%m-%d %H')
jq -r '.weather[0:2][] as $d | $d.hourly[]
       | [$d.date, (.time|tonumber/100|floor), .tempF, .weatherDesc[0].value]
       | @tsv' "$CACHE" \
| while IFS=$'\t' read -r date hh temp cond; do
    slot=$(printf '%s %02d' "$date" "$hh")
    [[ $slot < $now ]] && continue
    printf '  %-6s %4s°F  %s\n' \
      "$(date -j -f '%Y-%m-%d %H' "$slot" '+%-l%p' 2>/dev/null)" "$temp" "$cond"
  done | head -14
