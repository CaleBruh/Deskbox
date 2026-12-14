#!/bin/zsh
# The one thing battcheck-desktop.sh showed that the right column cannot:
# who else is logged in. Everything else in that script (battery, top CPU,
# watchlist, disk, clock) is already covered by a column module.
#
# This matters for battery: a fast-user-switched account keeps its processes
# running, and they are invisible in per-process CPU lists sorted globally.

me=$(whoami)
console=$(who | awk '/console/ {print $1}' | sort -u | tr '\n' ' ')

# Sum CPU and process count per other account, skipping root and system
# daemons (_-prefixed), which are not user sessions.
others=$(ps -axo user,pcpu 2>/dev/null \
  | awk -v me="$me" 'NR>1 && $1!=me && $1!="root" && $1 !~ /^_/ {
        cpu[$1]+=$2; n[$1]++
    } END {
        for (u in cpu) printf "%s %d %.1f\n", u, n[u], cpu[u]
    }' | sort)

line="SESSIONS  console: ${console% }"

if [[ -z $others ]]; then
  line+="   ·   no other accounts"
else
  hot=0 summary=''
  while read -r user nproc cpu; do
    summary+="${user} ${nproc}p "
    (( ${cpu%.*} >= 5 )) && hot=1 && summary+="(${cpu}%) "
  done <<< "$others"
  line+="   ·   other: ${summary% }"
  (( hot )) && line+="  ← burning cpu" || line+="  · idle"
fi

print -- "$line"
