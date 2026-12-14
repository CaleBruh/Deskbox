#!/bin/zsh
source "${0:A:h}/_lib.sh"

# A watchlist, kept because these two
# sync daemons periodically spin at ~100% of a core and flatten the battery.
#
# Deliberately filtered on CPU only, not owner: a check on the owner's name
# would silently never fire when the scripts run as a different user.
issues=0

read dcpu dname <<<"$(ps axo pcpu,comm -r 2>/dev/null \
  | grep -E "peopled|CallHistorySyncHelper" \
  | awk '$1+0>20 {print int($1), $2; exit}')"

audio=$(ps axo pcpu,comm 2>/dev/null | grep coreaudiod | grep -v grep \
  | awk '{print int($1); exit}')

playing=$(pmset -g assertions 2>/dev/null | grep -i "playing audio" \
  | grep -oE 'pid [0-9]+\([^)]*\)' | sed 's/pid [0-9]*(//;s/)//' | sort -u | head -1)

[[ -n $dcpu ]] && issues=$((issues+1))
(( ${audio:-0} >= 30 )) && issues=$((issues+1))

if (( issues == 0 )); then
  label_value 'status' 'all clear'
else
  label_value 'status' "$issues issue$( (( issues > 1 )) && print s)"
fi
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

if [[ -n $dcpu ]]; then
  row "${dname:t}" "loose ${dcpu}%"
else
  row 'sync daemons' 'idle'
fi

row 'coreaudiod' "${audio:-0}%"
row 'audio' "${playing:-silent}"
