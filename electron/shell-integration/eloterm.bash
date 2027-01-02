# Eloterm shell integration for Bash (RFC 0006).
# Started as `bash --rcfile <this file> -i`: it loads the person's own ~/.bashrc first, then adds marks
# that tell the terminal where each command starts and ends, its exit code and the current folder.
if [ -z "${__eloterm_rc_loaded-}" ]; then
  __eloterm_rc_loaded=1
  if [ -f "$HOME/.bashrc" ]; then
    . "$HOME/.bashrc"
  fi
fi

if [ -n "${__eloterm_loaded-}" ]; then
  return 0
fi
__eloterm_loaded=1

# ---- also sent to the shell of an SSH terminal (RFC 0006); there __eloterm_mark tells its marks from this computer's ----
# A command typed with a leading space is not recorded (RFC 0006), the shell's own rule.
case ":${HISTCONTROL-}:" in
  *:ignorespace:* | *:ignoreboth:*) ;;
  *) HISTCONTROL="${HISTCONTROL:+$HISTCONTROL:}ignorespace" ;;
esac

__eloterm_escape() {
  local s=$1
  s=${s//\\/\\\\}
  s=${s//;/\\x3b}
  s=${s//$'\n'/\\x0a}
  s=${s//$'\a'/}
  s=${s//$'\e'/}
  builtin printf '%s' "$s"
}

__eloterm_urlpath() {
  local LC_ALL=C s=$1 out='' c i
  for ((i = 0; i < ${#s}; i++)); do
    c=${s:i:1}
    case $c in
      [a-zA-Z0-9/._~-]) out+=$c ;;
      *) builtin printf -v c '%%%02X' "'$c"; out+=$c ;;
    esac
  done
  builtin printf '%s' "$out"
}

__eloterm_history_number() {
  local line
  line=$(HISTTIMEFORMAT='' builtin history 1)
  if [[ $line =~ ^\ *([0-9]+) ]]; then
    builtin printf '%s' "${BASH_REMATCH[1]}"
  fi
}

__eloterm_ready=0
__eloterm_running=0
__eloterm_last_history=$(__eloterm_history_number)

__eloterm_preexec() {
  [ "$__eloterm_ready" = 1 ] || return 0
  [ -n "${COMP_LINE-}" ] && return 0
  case "$BASH_COMMAND" in
    __eloterm_precmd*) return 0 ;;
  esac
  __eloterm_ready=0
  local line number command
  line=$(HISTTIMEFORMAT='' builtin history 1)
  if [[ $line =~ ^\ *([0-9]+)\*?\ +(.*)$ ]]; then
    number=${BASH_REMATCH[1]}
    command=${BASH_REMATCH[2]}
  fi
  if [ -n "${number-}" ] && [ "$number" != "$__eloterm_last_history" ]; then
    __eloterm_last_history=$number
    builtin printf '\e]633;E;%s%s\a' "$(__eloterm_escape "$command")" "${__eloterm_mark-}"
  else
    # Not in the shell's history (leading space, or history turned off): not recorded.
    builtin printf '\e]633;U%s\a' "${__eloterm_mark-}"
  fi
  builtin printf '\e]133;C%s\a' "${__eloterm_mark-}"
  __eloterm_running=1
}

__eloterm_precmd() {
  local code=$?
  __eloterm_code=$code
  if [ "$__eloterm_running" = 1 ]; then
    builtin printf '\e]133;D;%s%s\a' "$code" "${__eloterm_mark-}"
    __eloterm_running=0
  fi
  builtin printf '\e]7;file://%s%s\a' "${HOSTNAME-}" "$(__eloterm_urlpath "$PWD")"
  builtin printf '\e]133;A%s\a' "${__eloterm_mark-}"
  __eloterm_ready=1
  return $code
}

# Keep an existing DEBUG trap working.
__eloterm_previous_debug=$(trap -p DEBUG | sed -E "s/^trap -- '(.*)' DEBUG$/\1/")
if [ -n "$__eloterm_previous_debug" ]; then
  trap '__eloterm_preexec; eval "$__eloterm_previous_debug"' DEBUG
else
  trap '__eloterm_preexec' DEBUG
fi

if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == "declare -a"* ]]; then
  PROMPT_COMMAND=("__eloterm_precmd" "${PROMPT_COMMAND[@]}")
else
  PROMPT_COMMAND="__eloterm_precmd${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
fi

# Eloterm's themed prompt (RFC 0004), only when the person turned it on: blocks in the theme's colours for the user and
# machine, the folder and the git branch, then a mark that turns red when the last command failed. Reverse video puts
# a palette colour behind text in the theme's own background, so it reads in every theme. It runs after the person's
# own PROMPT_COMMAND, so it is the prompt that shows; turned off, their prompt is untouched.
if [ "${ELOTERM_PROMPT-}" = themed ]; then
  __eloterm_prompt() {
    __eloterm_branch=$(git symbolic-ref --short HEAD 2>/dev/null || git rev-parse --short HEAD 2>/dev/null)
    PS1='\[\e[0;7m\] \u@\h \[\e[0;7;34m\] \w '
    # the branch name is read through a variable, so characters in it are never run as prompt code
    [ -n "$__eloterm_branch" ] && PS1+='\[\e[0;7;32m\] ${__eloterm_branch} '
    if [ "${__eloterm_code:-0}" = 0 ]; then PS1+='\[\e[0m\] \[\e[32m\]❯\[\e[0m\] '; else PS1+='\[\e[0m\] \[\e[31m\]❯\[\e[0m\] '; fi
  }
  if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == "declare -a"* ]]; then
    PROMPT_COMMAND+=("__eloterm_prompt")
  else
    PROMPT_COMMAND="${PROMPT_COMMAND:+$PROMPT_COMMAND; }__eloterm_prompt"
  fi
fi
