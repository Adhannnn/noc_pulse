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

**Inline File Streaming**:
Delivery of host files directly to the browser runtime with dynamic MIME headers and inline disposition for immediate rendering.
_Avoid_: Direct download, raw dumping

**Multi-Format Preview Engine**:
Context-aware client presentation layer that selects the appropriate rendering view (image viewer, PDF viewer, rendered markdown, tabular CSV, or monospace code) based on detected file type.
_Avoid_: Universal viewer, generic file opener

**Tabular CSV Renderer**:
Client-side spreadsheet-like data grid that parses delimiter-separated logs and metrics into structured columns and rows.
_Avoid_: Excel viewer, table generator

**Safe Directory Scope**:
Whitelisted subset of host directories (`/home`, `/tmp`, `/opt`, `/var/log`) exposed to operators, shielding OS system roots from exploration.
_Avoid_: Chroot jail, hidden folders

**Safe Zone Write Guard**:
Backend validation layer ensuring file mutations (create, upload, rename, delete) can only occur inside designated safe directories.
_Avoid_: Write permission, file lock

**Tiered Deletion Confirmation**:
Multi-step interactive safeguard requiring operator confirmation before permanently unlinking files or directories from host storage.
_Avoid_: Delete dialog, popup warning
