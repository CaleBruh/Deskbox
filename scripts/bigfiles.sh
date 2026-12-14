#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

CACHE=${TMPDIR:-/tmp}/geeklet-bigfiles.txt
LOCK=${TMPDIR:-/tmp}/geeklet-bigfiles.lock
MAXAGE=21600   # 6h, same reasoning as storage.sh

# Same deal as storage.sh: the scan is far too expensive to run inline on a
# machine already fighting for battery, so it is detached and niced and the
# geeklet always renders whatever the last pass produced.
if [[ ! -f $CACHE ]] || (( $(date +%s) - $(stat -f %m "$CACHE") > MAXAGE )); then
  if mkdir "$LOCK" 2>/dev/null; then
    (
      trap 'rmdir "$LOCK" 2>/dev/null' EXIT
      nice -n 19 find "$HOME" -type f -size +100M \
        ! -path '*/.Trash/*' ! -path '*/Library/Caches/*' \
        -exec stat -f '%z%t%N' {} + 2>/dev/null \
        | sort -rn | head -24 > "${CACHE}.tmp" 2>/dev/null
      [[ -s ${CACHE}.tmp ]] && mv "${CACHE}.tmp" "$CACHE" || : > "$CACHE"
      rm -f "${CACHE}.tmp"
    ) >/dev/null 2>&1 &!
  fi
fi

label_value 'largest files' '>100M'
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

if [[ ! -f $CACHE ]]; then
  row 'scanning…' 'first pass runs in background'
  exit 0
fi
if [[ ! -s $CACHE ]]; then
  row 'none over 200M' '—'
  exit 0
fi

while IFS=$'\t' read -r bytes file; do
  name=${file#$HOME/}
  max=$(( WIDTH - 12 ))
  (( ${#name} > max )) && name="…${name[-$((max-1)),-1]}"
  printf '  %-*s %9s\n' $max "$name" "$(human $bytes)"
done < "$CACHE"
