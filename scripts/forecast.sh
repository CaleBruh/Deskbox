#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"
source "${0:A:h}/_wttr.sh"

# Shares weather.sh's cache, so this costs no extra network call.
wttr_fetch

if [[ ! -s $WTTR_CACHE ]]; then
  label_value 'forecast' 'unavailable'
  exit 0
fi

label_value 'forecast' '3 day'
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

jq -r '.weather[] | [.date, .mintempF, .maxtempF,
                     (.hourly[4].weatherDesc[0].value // "—")] | @tsv' "$WTTR_CACHE" \
| while IFS=$'\t' read -r date lo hi cond; do
    day=$(date -j -f '%Y-%m-%d' "$date" '+%a %d' 2>/dev/null)
    printf '  %-9s %3s–%3s°F   %s\n' "$day" "$lo" "$hi" "$cond"
  done

print -- ''

IFS=$'\t' read -r sunrise sunset phase illum <<<"$(jq -r '.weather[0].astronomy[0]
  | [.sunrise, .sunset, .moon_phase, .moon_illumination] | @tsv' "$WTTR_CACHE")"

label_value 'sun' "↑ ${sunrise}   ↓ ${sunset}"
label_value 'moon' "${phase}  ${illum}%"
