#!/bin/zsh
# Shared helpers for the desktop geeklets.
# Minimal monochrome style: uppercase labels, right-aligned values,
# hierarchy carried by character weight rather than colour (GeekTool
# shell geeklets render a single colour per geeklet).

# Scripts may set WIDTH before sourcing to get a wider column; the right-hand
# stats stack leaves it at the default 34.
: ${WIDTH:=34}        # total line width in characters
: ${BAR_WIDTH:=$WIDTH} # bar spans the full line

FILL='━'   # ━ heavy horizontal
EMPTY='┄'  # ┄ light triple-dash

# label_value <label> <value> — "CPU                          23%"
label_value() {
  local label=${1:u} value=$2
  local pad=$(( WIDTH - ${#label} - ${#value} ))
  (( pad < 1 )) && pad=1
  printf '%s%*s%s\n' "$label" $pad '' "$value"
}

# bar <percent 0-100> — draws a full-width meter
bar() {
  local pct=${1%.*}
  (( pct < 0 )) && pct=0
  (( pct > 100 )) && pct=100
  local filled=$(( pct * BAR_WIDTH / 100 ))
  local empty=$(( BAR_WIDTH - filled ))
  local out=''
  (( filled > 0 )) && out+=$(printf "$FILL%.0s" {1..$filled})
  (( empty  > 0 )) && out+=$(printf "$EMPTY%.0s" {1..$empty})
  print -- "$out"
}

# row <indent-label> <value> — secondary line, dimmed by indentation
row() {
  local label="  $1" value=$2
  local max=$(( WIDTH - ${#value} - 2 ))
  (( ${#label} > max )) && label=${label[1,$max]}
  local pad=$(( WIDTH - ${#label} - ${#value} ))
  (( pad < 1 )) && pad=1
  printf '%s%*s%s\n' "$label" $pad '' "$value"
}

# human <bytes> — 4.2G / 512M / 9.1K
human() {
  local b=$1
  if   (( b >= 1073741824 )); then printf '%.1fG\n' $(( b / 1073741824.0 ))
  elif (( b >= 1048576 ));    then printf '%.0fM\n' $(( b / 1048576.0 ))
  elif (( b >= 1024 ));       then printf '%.0fK\n' $(( b / 1024.0 ))
  else printf '%dB\n' $b
  fi
}
