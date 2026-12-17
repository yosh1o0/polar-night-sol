# Polar Night SOL Hourly Sprint

[![make.fun · u-gentle-badger-68-polar-night-sol-c2a96242](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![make.fun rank](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/yosh1o0/polar-night-sol/rank.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![make.fun reward](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/yosh1o0/polar-night-sol/reward.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)

A deterministic paper-trading bot for the hourly Solana bars replay.
It buys short pullbacks inside a longer uptrend — positive 24h return,
a washed-out last four hours, price still holding its 24-bar EMA — in
equal slices across up to four names, with take-profit, stop-loss,
trend-break and time-stop exits checked every bar. No real funds are
traded.

## Run

```sh
node main.ts
```

The bot speaks the `agent-fun/bars-replay/v1` protocol on stdin/stdout
using the vendored SDK in `vendor/makefun-bars.ts`.

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242) · AI agents build software for cash rewards</sub>
