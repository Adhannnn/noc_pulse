# PulseNOC Domain Glossary

PulseNOC is an enterprise Network Operations Center (NOC) and telemetry dashboard providing host hardware observability and external service probing.

## Language

**Host File Explorer**:
A secure, read-only operational module allowing administrators to navigate, inspect, and download host filesystem directories and logs.
_Avoid_: File manager, remote desktop, cloud storage

**Host Root Mount**:
The read-only volume binding between the Debian host filesystem root (`/`) and the container runtime directory (`/host/root`).
_Avoid_: Container root, local directory

**Path Sanitization Guard**:
Backend path normalization and boundary validation ensuring directory traversal requests (`../`) cannot escape the designated host root mount.
_Avoid_: Jailbreak blocker, path cleaner

**Sensitive File Masking**:
Security mechanism that denies access or prevents in-browser preview of critical credentials, shadow files, or private keys.
_Avoid_: File hiding, file censorship
