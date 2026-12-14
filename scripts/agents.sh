#!/bin/zsh
WIDTH=50
source "${0:A:h}/_lib.sh"

# What launches at login. Worth watching on this machine: the freeze agent for
# the runaway sync daemons lives here, and third-party updaters are a common
# source of background churn.
user_dir=~/Library/LaunchAgents
sys_dir=/Library/LaunchAgents

n_user=$(ls "$user_dir" 2>/dev/null | grep -c '\.plist$')
n_sys=$(ls "$sys_dir" 2>/dev/null | grep -c '\.plist$')

label_value 'launch agents' "${n_user} user  ·  ${n_sys} system"
print -- "$(printf "$FILL%.0s" {1..$WIDTH})"

# Mark each as loaded or not, so a plist that exists but was never bootstrapped
# is visible rather than silently inert.
loaded=$(launchctl list 2>/dev/null | awk 'NR>1 {print $3}')

ls "$user_dir" 2>/dev/null | grep '\.plist$' | head -8 | while read -r f; do
  label=${f%.plist}
  short=${label##*.}
  if print -- "$loaded" | grep -qx "$label"; then
    state='loaded'
  else
    state='not loaded'
  fi
  max=$(( WIDTH - 14 ))
  (( ${#label} > max )) && label="…${label[-$((max-1)),-1]}"
  printf '  %-*s %11s\n' $max "$label" "$state"
done
