ZDOTDIR=$ELOTERM_USER_ZDOTDIR
[[ -f $ZDOTDIR/.zshrc ]] && source $ZDOTDIR/.zshrc
# From here on zsh reads the person's own .zlogin and history settings.
ZDOTDIR=$ELOTERM_USER_ZDOTDIR

# ---- also sent to the shell of an SSH terminal (RFC 0006); there __eloterm_mark tells its marks from this computer's ----
setopt HIST_IGNORE_SPACE
autoload -Uz add-zsh-hook

__eloterm_escape() {
  local s=$1
  s=${s//\\/\\\\}
  s=${s//;/\\x3b}
  s=${s//$'\n'/\\x0a}
  print -rn -- "$s"
}

__eloterm_running=0

__eloterm_preexec() {
  if [[ $1 == ' '* ]]; then
    print -n "\e]633;U${__eloterm_mark-}\a"
  else
    print -rn -- $'\e]633;E;'"$(__eloterm_escape "$1")${__eloterm_mark-}"$'\a'
  fi
  print -n "\e]133;C${__eloterm_mark-}\a"
  __eloterm_running=1
}

__eloterm_precmd() {
  local code=$?
  if (( __eloterm_running )); then
    print -n "\e]133;D;$code${__eloterm_mark-}\a"
    __eloterm_running=0
  fi
  print -rn -- $'\e]7;file://'"$HOST${PWD// /%20}"$'\a'
  print -n "\e]133;A${__eloterm_mark-}\a"
}

add-zsh-hook preexec __eloterm_preexec
add-zsh-hook precmd __eloterm_precmd

# Eloterm's themed prompt (RFC 0004), only when turned on; see eloterm.bash. Added after the person's own hooks, so it
# is the prompt that shows. The branch loses $, ` and \ and has % doubled, so it shows as text even with PROMPT_SUBST.
if [[ ${ELOTERM_PROMPT-} == themed ]]; then
  __eloterm_prompt() {
    local branch
    branch=$(git symbolic-ref --short HEAD 2>/dev/null || git rev-parse --short HEAD 2>/dev/null)
    PROMPT=$'%{\e[0;7m%} %n@%m %{\e[0;7;34m%} %~ '
    branch=${branch//[\$\`\\]/}
    [[ -n $branch ]] && PROMPT+=$'%{\e[0;7;32m%} '"${branch//\%/%%}"' '
    PROMPT+=$'%{\e[0m%} %(?.%{\e[32m%}.%{\e[31m%})\u276f%{\e[0m%} '
  }
  add-zsh-hook precmd __eloterm_prompt
fi
