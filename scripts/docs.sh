#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

# The Office "Recent" widgets read each app's LSSharedFileList .sfl3 file,
# which is a binary plist of opaque bookmark blobs — not practical to parse
# from a shell. Spotlight is also not indexing this volume (mdfind returns
# nothing), so fall back to mtime across the folders documents actually live in.
# Whole home rather than a few folders: the OneDrive tree is online-only (no
# local files at all), so restricting to Desktop/Documents/Downloads found just
# five. Library is excluded or app bundles swamp the list.
ROOTS=(~)
DEPTH=4
COUNT=9

label_value 'recent documents' ''
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

found=$(find $ROOTS -maxdepth $DEPTH -type f \
          \( -iname '*.docx' -o -iname '*.doc' \
          -o -iname '*.pptx' -o -iname '*.ppt' \
          -o -iname '*.xlsx' -o -iname '*.xls' \
          -o -iname '*.pdf' -o -iname '*.key' -o -iname '*.pages' \
          -o -iname '*.numbers' -o -iname '*.csv' -o -iname '*.md' \) \
          ! -name '~$*' ! -path '*/.*' ! -path '*/Library/*' \
          -exec stat -f '%m%t%N' {} + 2>/dev/null | sort -rn | head -$COUNT)

if [[ -z $found ]]; then
  row 'none found' '—'
  exit 0
fi

# NB: do not name this variable `path` — in zsh that is the array form of $PATH,
# and assigning to it wipes the command search path for the rest of the script.
print -- "$found" | while IFS=$'\t' read -r mtime file; do
  name=${file:t:r}
  case ${file:e:l} in
    doc|docx)   kind=DOC ;;
    ppt|pptx)   kind=PPT ;;
    xls|xlsx)   kind=XLS ;;
    pdf)        kind=PDF ;;
    numbers)    kind=NUM ;;
    csv)        kind=CSV ;;
    md)         kind=MD  ;;
    key)        kind=KEY ;;
    pages)      kind=PGS ;;
    *)          kind='—' ;;
  esac
  # Trim to fit: 2 indent + 3 kind + 1 + name + 2 + 6 date
  max=$(( WIDTH - 14 ))
  (( ${#name} > max )) && name="${name[1,$((max-1))]}…"
  printf '  %-3s %-*s %6s\n' "$kind" $max "$name" "$(date -r "$mtime" '+%b %d')"
done
