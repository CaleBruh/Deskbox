#!/bin/zsh
source "${0:A:h}/_lib.sh"

# "/" is the sealed, read-only system volume — its Used/Capacity describe the
# system snapshot, not your storage. The Data volume shares the same APFS
# container, so read it and derive used from (container total - free). That
# also folds in snapshots and the system volume, which a plain Used column
# leaves out.
read size avail <<<"$(df -k /System/Volumes/Data | awk 'NR==2 {print $2, $4}')"
used=$(( size - avail ))
pct=$(( used * 100 / size ))

label_value 'disk' "$(human $(( avail * 1024 ))) free"
bar $pct
label_value 'used' "$(human $(( used * 1024 ))) / $(human $(( size * 1024 )))"
