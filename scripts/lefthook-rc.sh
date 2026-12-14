nm_top="$(git rev-parse --show-toplevel 2>/dev/null)" || nm_top=""
nm_lefthook="${nm_top:+$nm_top/node_modules/lefthook/bin/index.js}"

nm_pick() {
  for nm_candidate in "$@"; do
    if [ -f "$nm_candidate" ]; then
      nm_lefthook="$nm_candidate"
      return 0
    fi
  done
  return 1
}

case "$(uname -s 2>/dev/null)" in
  MINGW* | MSYS* | CYGWIN*)
    if [ -n "$nm_top" ]; then
      case "$(uname -m 2>/dev/null)" in
        aarch64 | arm64) nm_arch="arm64" ;;
        x86_64 | amd64) nm_arch="x64" ;;
        *) nm_arch="*" ;;
      esac
      nm_pick "$nm_top"/node_modules/lefthook-windows-"$nm_arch"/bin/lefthook.exe ||
        nm_pick "$nm_top"/node_modules/.bun/lefthook-windows-"$nm_arch"@*/node_modules/lefthook-windows-"$nm_arch"/bin/lefthook.exe ||
        nm_pick "$nm_top"/node_modules/lefthook-windows-*/bin/lefthook.exe ||
        nm_pick "$nm_top"/node_modules/.bun/lefthook-windows-*/node_modules/lefthook-windows-*/bin/lefthook.exe ||
        nm_pick "$nm_top/node_modules/.bin/lefthook.exe" ||
        true
      unset nm_arch
    fi
    ;;
esac

unset -f nm_pick
unset nm_candidate nm_top

if [ ! -f "$nm_lefthook" ]; then
  echo "nsh-mindmap: lefthook is missing in this worktree; run bun install at repo root." >&2
  exit 1
fi
export LEFTHOOK_BIN="$nm_lefthook"
unset nm_lefthook
