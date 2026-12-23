java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar --port 8080 >/home/user/handover-wip/scripts/emu.log 2>&1 & P=$!
for i in $(seq 60); do curl -s 127.0.0.1:8080 >/dev/null && break; sleep 0.5; done
"$@"; R=$?; kill $P; wait $P 2>/dev/null; exit $R
