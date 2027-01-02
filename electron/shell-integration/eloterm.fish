# Eloterm shell integration for Fish (RFC 0006).
# Loaded with `fish --init-command 'source <this file>'`, which runs after the person's own config.fish. It adds marks
# that tell the terminal where each command starts and ends, its exit code and the current folder. Fish itself never
# saves a command typed with a leading space; the same rule applies to Eloterm's history.
if set -q __eloterm_loaded; or not status is-interactive
    return 0
end
set -g __eloterm_loaded 1
# ---- also sent to the shell of an SSH terminal (RFC 0006); there __eloterm_mark tells its marks from this computer's ----
set -g __eloterm_running 0
set -g __eloterm_status 0

function __eloterm_escape
    set -l s (string replace -a -- '\\' '\\\\' $argv[1] | string collect)
    set s (string replace -a -- ';' '\\x3b' $s | string collect)
    set s (string replace -a -- \n '\\x0a' $s | string collect)
    set s (string replace -a -- \a '' $s | string collect)
    set s (string replace -a -- \e '' $s | string collect)
    printf '%s' $s
end

function __eloterm_preexec --on-event fish_preexec
    if string match -q -- ' *' $argv[1]
        printf '\e]633;U%s\a' "$__eloterm_mark"
    else
        printf '\e]633;E;%s%s\a' (__eloterm_escape $argv[1]) "$__eloterm_mark"
    end
    printf '\e]133;C%s\a' "$__eloterm_mark"
    set -g __eloterm_running 1
end

function __eloterm_postexec --on-event fish_postexec
    set -g __eloterm_status $status
end

function __eloterm_prompt --on-event fish_prompt
    if test $__eloterm_running = 1
        printf '\e]133;D;%s%s\a' $__eloterm_status "$__eloterm_mark"
        set -g __eloterm_running 0
    end
    printf '\e]7;file://%s%s\a' $hostname (string escape --style=url -- $PWD)
    printf '\e]133;A%s\a' "$__eloterm_mark"
end

# Eloterm's themed prompt (RFC 0004), only when turned on; see eloterm.bash. This file runs after the person's own
# config.fish, so this prompt replaces theirs only in Eloterm, and only while the setting is on.
if test "$ELOTERM_PROMPT" = themed
    function fish_prompt
        set -l code $status
        set -l branch (git symbolic-ref --short HEAD 2>/dev/null; or git rev-parse --short HEAD 2>/dev/null)
        printf '\e[0;7m %s@%s \e[0;7;34m %s ' $USER (prompt_hostname) (prompt_pwd)
        test -n "$branch"; and printf '\e[0;7;32m %s ' $branch
        if test $code -eq 0
            printf '\e[0m \e[32m❯\e[0m '
        else
            printf '\e[0m \e[31m❯\e[0m '
        end
    end
end
