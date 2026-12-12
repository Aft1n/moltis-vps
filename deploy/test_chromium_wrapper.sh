#!/usr/bin/env sh
# Self-check for ui/skills/browser/moltis-chromium. Run: sh deploy/test_chromium_wrapper.sh
# Uses mktemp dirs and a fake browser (CHROMIUM_BIN) that records the arguments it receives, so
# nothing touches a real Chromium or profile.
set -u

here="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
wrapper="$here/../ui/skills/browser/moltis-chromium"
tmp="$(mktemp -d)" || exit 1
sleepers=""
trap 'kill $sleepers 2>/dev/null; rm -rf "$tmp"' EXIT

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

fake="$tmp/fake-chromium"
cat > "$fake" <<'EOF'
#!/usr/bin/env sh
printf '%s\n' "$@" > "$MOLTIS_TEST_ARGS"
EOF
chmod 755 "$fake"

# run_wrapper <record-file> [wrapper args...]: the fake browser must be exec'd and record the copy.
run_wrapper() {
  rec="$1"
  shift
  rm -f "$rec"
  MOLTIS_TEST_ARGS="$rec" CHROMIUM_BIN="$fake" sh "$wrapper" "$@" || fail "wrapper exited nonzero"
  [ -f "$rec" ] || fail "wrapper did not exec the browser"
}

# check_args <record-file> [expected args...]: every argument arrives byte-identical, spaces included.
check_args() {
  rec="$1"
  shift
  expected="$tmp/expected"
  : > "$expected"
  for arg in "$@"; do
    printf '%s\n' "$arg" >> "$expected"
  done
  diff -u "$expected" "$rec" >&2 || fail "browser arguments changed"
}

# check_lock_gone <dir>: no Singleton* files remain.
check_lock_gone() {
  if [ -L "$1/SingletonLock" ] || [ -e "$1/SingletonLock" ] || [ -e "$1/SingletonCookie" ] || [ -S "$1/SingletonSocket" ]; then
    fail "stale lock files left in $1"
  fi
}

# A copy of sleep under a chromium-ish name fakes a running Chromium's command line.
cp /bin/sleep "$tmp/chromium-fake" || fail "cannot copy sleep"
cp /bin/sleep "$tmp/idle-sleeper" || fail "cannot copy sleep"

# 1. No lock: straight exec, all arguments intact.
dir="$tmp/p1"
mkdir -p "$dir"
run_wrapper "$tmp/a1" --user-data-dir="$dir" --window-size=1280,800 \
  --user-agent="Hello World" "two words" --headless=new
check_args "$tmp/a1" --user-data-dir="$dir" --window-size=1280,800 \
  --user-agent="Hello World" "two words" --headless=new

# 2. Stale lock (dead PID): lock files removed, browser still launched with the same args.
dir="$tmp/p2"
mkdir -p "$dir"
ln -s 'testhost-9999999' "$dir/SingletonLock" || fail "cannot create symlink"
: > "$dir/SingletonCookie"
run_wrapper "$tmp/a2" --user-data-dir="$dir" --headless=new
check_args "$tmp/a2" --user-data-dir="$dir" --headless=new
check_lock_gone "$dir"

# 3. Live lock held by a Chromium-like process: it is stopped (graceful TERM, then KILL) and the
#    lock is removed before the new browser starts.
dir="$tmp/p3"
mkdir -p "$dir"
"$tmp/chromium-fake" 60 &
pid=$!
sleepers="$sleepers $pid"
ln -s "testhost-$pid" "$dir/SingletonLock" || fail "cannot create symlink"
run_wrapper "$tmp/a3" --user-data-dir="$dir" --headless=new
check_args "$tmp/a3" --user-data-dir="$dir" --headless=new
if kill -0 "$pid" 2>/dev/null; then
  fail "live Chromium-like process $pid survived"
fi
wait "$pid" 2>/dev/null || true
check_lock_gone "$dir"

# 4. Live lock held by a PID that got reused (cmdline is not a browser): never signaled, lock removed.
dir="$tmp/p4"
mkdir -p "$dir"
"$tmp/idle-sleeper" 60 &
pid=$!
sleepers="$sleepers $pid"
ln -s "testhost-$pid" "$dir/SingletonLock" || fail "cannot create symlink"
run_wrapper "$tmp/a4" --user-data-dir="$dir" --headless=new
check_args "$tmp/a4" --user-data-dir="$dir" --headless=new
kill -0 "$pid" 2>/dev/null || fail "unrelated process $pid was killed"
kill "$pid" 2>/dev/null
wait "$pid" 2>/dev/null || true
check_lock_gone "$dir"

echo "ok: 4 wrapper cases passed"
