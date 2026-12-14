#!/bin/zsh
source "${0:A:h}/_lib.sh"

total=$(sysctl -n hw.memsize)
pagesize=$(vm_stat | sed -n 's/.*page size of \([0-9]*\).*/\1/p')

# Match Activity Monitor's "Memory Used": anonymous pages + wired + compressed.
eval "$(vm_stat | sed -n \
  -e 's/^Pages wired down: *\([0-9]*\)\./wired=\1/p' \
  -e 's/^Anonymous pages: *\([0-9]*\)\./anon=\1/p' \
  -e 's/^Pages occupied by compressor: *\([0-9]*\)\./comp=\1/p')"

used=$(( (anon + wired + comp) * pagesize ))
pct=$(( used * 100 / total ))

# Memory pressure is the number Activity Monitor actually colours on.
pressure=$(memory_pressure 2>/dev/null | sed -n 's/.*free percentage: *\([0-9]*\)%.*/\1/p')
[[ -n $pressure ]] && pressure=$(( 100 - pressure ))

label_value 'memory' "$(human $used) / $(human $total)"
bar $pct
[[ -n $pressure ]] && label_value 'pressure' "${pressure}%"
print -- ''

ps -Aco rss=,comm= | sort -rn | head -4 | while read r name; do
  row "${name:t}" "$(human $(( r * 1024 )))"
done
