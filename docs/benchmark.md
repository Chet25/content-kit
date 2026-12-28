# Offline DOCX benchmark

On 23 December 2026 the offline converter processed **10,000 inputs in 321.937 seconds** with four concurrent CLI processes on a four-vCPU Azure development VM. All 9,300 unique documents matched the expected paragraph count and ordered text. Five hundred repeated files produced no additional output. The 200 intentionally invalid files each returned NOT_DOCX.

The table gives time from CLI launch through exit. Fixture generation and subsequent output verification are outside that interval. The full sequence took 427.588 seconds. Throughput includes skips and rejections. The last column measures time between consecutive receipts in each process, including time to the first receipt.

| Inputs | Processes | Converted / duplicate / invalid | Seconds | Inputs/min | Input bytes/s | p50 / p95 / p99 gap in ms |
|---:|---:|---:|---:|---:|---:|---|
| 1 | 1 | 1 / 0 / 0 | 0.123 | 486 | 356165 | 116.631 / 116.631 / 116.631 |
| 10 | 1 | 10 / 0 / 0 | 0.826 | 726 | 531782 | 77.748 / 117.108 / 117.108 |
| 100 | 4 | 93 / 5 / 2 | 3.394 | 1768 | 1268928 | 129.721 / 131.678 / 187.328 |
| 1,000 | 4 | 930 / 50 / 20 | 32.244 | 1861 | 1335478 | 129.904 / 132.352 / 133.836 |
| 10,000 | 4 | 9300 / 500 / 200 | 321.937 | 1864 | 1337610 | 130.105 / 132.993 / 135.247 |

## Test conditions

- Ubuntu, Linux 7.0.0-1027-azure x86_64, Python 3.12.3. No separate warmup. One ascending sequence. The last run read 430,626,428 input bytes.
- Systemd enforced 8 GiB across the whole test group with swap disabled. Group memory peaked at 937.4 MiB including cache. Per-process peak RSS was not sampled.
- Source revision 151c0f3 with checks/scale.py from c04784a. The later quote-style change was outside this run. The fixture has 100 plain paragraphs, 3,000 words and no images. Its SHA-256 is 4fd9645c33bb0b4c611e292ef20c506503d4b48fbec2e3aa2bd5022b3e3c27af. Each unique copy changes the first word. Each shard writes to a separate directory and only receives its own duplicates.
- Verification checks input digests, exact receipt counts, archive identity and joined text against the fixture. No model calls, agent tokens, network uploads, database commits or human review are involved. Image-heavy documents, complex layouts and concurrent submissions to one website need separate measurements. Use these results only for offline capacity estimates.

## Repeat from the source root

On Linux with systemd and a user manager, run

    systemd-run --user --working-directory="$PWD" -p MemoryMax=8G -p MemorySwapMax=0 --wait --pipe python3 checks/scale.py

For a quick check run python checks/scale.py 1 10 100. Temporary input and output folders are discarded when the run exits. Each line of JSON gives one measured size. Assert failures stop the run. Do not run with Python optimization enabled.
