#!/bin/bash
set -eu
cd "$(dirname "$0")"
test -d integration
test -d runtime
test -d home
test -f integration/cmd
test -d integration/current/client
test ! -L integration
test ! -L runtime
exec bwrap --die-with-parent --unshare-user --unshare-net --unshare-pid --unshare-ipc --unshare-uts --hostname sidebar-native-lab \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/sbin /sbin \
  --ro-bind /etc /etc --dev /dev --dev-bind /dev/kvm /dev/kvm --proc /proc --tmpfs /tmp --tmpfs /run \
  --bind "$PWD" /android-lab --bind "$PWD/integration" /lab --chdir /android-lab --clearenv \
  --setenv PATH /usr/bin:/usr/sbin --setenv HOME /android-lab/home --setenv ANDROID_USER_HOME /android-lab/home/.android \
  --setenv ANDROID_AVD_HOME /android-lab/home/.android/avd --setenv ANDROID_EMULATOR_HOME /android-lab/home/.android \
  --setenv LANG C.UTF-8 --setenv USER android-lab --setenv SHELL /bin/bash \
  -- "$@"
