#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

CACHE=${TMPDIR:-/tmp}/geeklet-storage.txt
LOCK=${TMPDIR:-/tmp}/geeklet-storage.lock
MAXAGE=21600   # 6h: a du sweep of $HOME is far too expensive to run often

# A full du of $HOME takes tens of seconds and pins a core — exactly the kind of
# background churn that is draining this machine. So the scan NEVER runs inline:
# the geeklet always renders the existing cache immediately, and a stale cache
# triggers a detached, niced rescan that updates the file for the next refresh.
if [[ ! -f $CACHE ]] || (( $(date +%s) - $(stat -f %m "$CACHE") > MAXAGE )); then
  if mkdir "$LOCK" 2>/dev/null; then
    (
      trap 'rmdir "$LOCK" 2>/dev/null' EXIT
      # Depth-1 of $HOME plus the inside of Library, which is normally where
      # the space actually goes. TCC-protected folders simply error out.
      # Drop the ~/Library line itself: its children are listed separately, and
      # showing both makes the parent look like an extra 25G of its own.
      nice -n 19 du -sk "$HOME"/*(N) "$HOME"/Library/*(N) 2>/dev/null \
        | grep -v "	${HOME}/Library\$" \
        | sort -rn | head -18 > "${CACHE}.tmp" 2>/dev/null
      [[ -s ${CACHE}.tmp ]] && mv "${CACHE}.tmp" "$CACHE" || rm -f "${CACHE}.tmp"
    ) >/dev/null 2>&1 &!
  fi
fi

avail=$(df -k /System/Volumes/Data | awk 'NR==2 {print $4}')
label_value 'storage' "$(human $(( avail * 1024 ))) free"
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

if [[ ! -s $CACHE ]]; then
  row 'scanning…' 'first pass runs in background'
  exit 0
fi

while read -r kb dir; do
  name=${dir#$HOME/}
  max=$(( WIDTH - 12 ))
  (( ${#name} > max )) && name="${name[1,$((max-1))]}…"
  printf '  %-*s %9s\n' $max "$name" "$(human $(( kb * 1024 )))"
done < "$CACHE"

print -- ''
label_value 'scanned' "$(date -r "$CACHE" '+%b %d %H:%M')"
