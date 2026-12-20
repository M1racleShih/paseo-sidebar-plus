#!/bin/bash
set -eu
test "$(hostname)" = sidebar-native-lab
test "$HOME" = /android-lab/home
test ! -e /home
test ! -e /data
test ! -e /dev/bus/usb
test -z "$(ip route show)"
cd /android-lab
test -f runtime/data.ext4
test ! -L runtime/data.ext4
printf "%s  %s\n" 735cb962ec6bd92b62eb82a812831a38d79a0dfdf12b7973d2d0f7ab001ba68e Bliss-v16.9.7-x86_64-OFFICIAL-foss-20241011.complete.iso | sha256sum -c -
mkdir -p iso-files
isoinfo -R -i Bliss-v16.9.7-x86_64-OFFICIAL-foss-20241011.complete.iso -x /kernel > iso-files/kernel
isoinfo -R -i Bliss-v16.9.7-x86_64-OFFICIAL-foss-20241011.complete.iso -x /initrd.img > iso-files/initrd.img
test -s iso-files/kernel
test -s iso-files/initrd.img
export LD_LIBRARY_PATH=/android-lab/qemu-root/usr/lib/x86_64-linux-gnu:/android-lab/qemu-root/usr/lib/x86_64-linux-gnu/android
runtime=/android-lab/runtime
mkdir -p "$runtime"
exec /android-lab/qemu-root/usr/bin/qemu-system-x86_64 \
  -enable-kvm -machine q35,vmport=off -cpu host -smp 2 -m 3072 \
  -L /android-lab/qemu-root/usr/share/qemu \
  -bios /android-lab/qemu-root/usr/share/seabios/bios-256k.bin \
  -display none -vga none -device VGA,romfile=/android-lab/qemu-root/usr/share/seabios/vgabios-stdvga.bin \
  -kernel /android-lab/iso-files/kernel -initrd /android-lab/iso-files/initrd.img \
  -append 'root=/dev/ram0 SRC=/ DATA=/dev/vda nomodeset HWACCEL=0 SETUPWIZARD=0 console=ttyS0 androidboot.console=ttyS0' \
  -drive file=/android-lab/Bliss-v16.9.7-x86_64-OFFICIAL-foss-20241011.complete.iso,media=cdrom,readonly=on \
  -drive file=/android-lab/runtime/data.ext4,format=raw,if=virtio \
  -device e1000,netdev=net0,romfile= \
  -netdev user,id=net0,hostfwd=tcp:127.0.0.1:45555-:5555 \
  -chardev socket,id=console,path="$runtime/serial.sock",server=on,wait=off,logfile="$runtime/serial.log" \
  -serial chardev:console -monitor unix:"$runtime/monitor.sock",server=on,wait=off \
  -qmp unix:"$runtime/qmp.sock",server=on,wait=off \
  -no-reboot
