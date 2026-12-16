# Solana 1H Rotation — Volatility-Scaled Momentum

[![make.fun](https://make.fun/badge/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397.svg)](https://make.fun/bounty/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397)
[![rank](https://make.fun/badge/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397/Diamondpeter/solana-1h-rotation-entry/rank.svg)](https://make.fun/bounty/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397)
[![reward](https://make.fun/badge/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397/Diamondpeter/solana-1h-rotation-entry/reward.svg)](https://make.fun/bounty/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397)

A deterministic hourly-bars bot for the make.fun bars-replay harness.
Every 6 bars it ranks the seven assets by blended trailing momentum
(6h/12h/24h) divided by realised volatility, holds only the top three
above their 24h mean, sizes inversely to volatility, and sits in cash
when market breadth turns negative. Hard and trailing stops run every
bar. No clock, no randomness, no network.

Entry: [make.fun bounty](https://make.fun/bounty/u-vinzsenzo-solana-1h-bars-sprint-7b8f6397)
