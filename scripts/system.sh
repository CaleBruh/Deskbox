#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

# Everything here comes from sysctl/sw_vers rather than system_profiler, which
# takes seconds and would be wasteful at any refresh interval.
label_value 'system' "$(sysctl -n hw.model 2>/dev/null)"
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

label_value 'macos' "$(sw_vers --productVersion) ($(sw_vers --buildVersion))"
label_value 'kernel' "$(uname -r)"
label_value 'chip' "$(sysctl -n machdep.cpu.brand_string 2>/dev/null)"
label_value 'cores' "$(sysctl -n hw.perflevel0.physicalcpu 2>/dev/null || sysctl -n hw.physicalcpu) perf  $(sysctl -n hw.perflevel1.physicalcpu 2>/dev/null || print 0) eff"
label_value 'memory' "$(human $(sysctl -n hw.memsize))"

# This machine records no thermal/CPU-power status at all (pmset -g therm
# returns only "has been recorded" notes), so there is nothing to show unless
# the system starts throttling — in which case the line appears on its own.
thermal=$(pmset -g therm 2>/dev/null | sed -n 's/.*CPU_Speed_Limit[^0-9]*\([0-9]*\).*/\1/p' | head -1)
[[ -n $thermal ]] && label_value 'cpu speed limit' "${thermal}%"

label_value 'disk' "$(diskutil info / 2>/dev/null | sed -n 's/.*Volume Name: *//p' | head -1)"
