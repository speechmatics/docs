---
title: Deployments — Overview
description: "Learn about the different ways to use our APIs, including cloud services and on-prem containers."
---

# Overview

## Cloud

Leverage Speechmatics’ cloud services for easy, scalable, and fully managed speech-to-text and translation capabilities.

The best way to get started using Speechmatics' cloud services is:

- Create an account in our [Portal](https://portal.speechmatics.com/)
- Check out our [Realtime transcription](/speech-to-text/realtime/quickstart.mdx)
- Check out our [Batch transcription](/speech-to-text/batch/quickstart.mdx)
- Check out our [Agent STT](/speech-to-text/agent-stt/quickstart.mdx)

## On-prem

Deploy Speechmatics services in your own environment using containers. This option provides maximum control over your deployment and data.

- [CPU speech-to-text container](/deployments/container/cpu-speech-to-text): Deploy the Speechmatics speech-to-text engine as a CPU based containerized service on your own hardware.
- [GPU speech-to-text container](/deployments/container/gpu-speech-to-text): Deploy the Speechmatics speech-to-text engine as a GPU based containerized service on your own hardware.
- [Kubernetes](/deployments/kubernetes): Deploy the Speechmatics application as a Kubernetes service on your own hardware or your choosen cloud vendor.
- [Language ID container](/deployments/container/language-id): Identify the language spoken in your audio using the Language ID container.
- [Translation container](/deployments/container/gpu-translation): Translate audio from one language to another using the Translation container.

## Feature availability

Feature availability varies depending on the deployment method you choose. Below is a table summarizing the speech to text feature availability for each deployment method and processing mode.

Agent STT is available on SaaS, and on-prem only through [Kubernetes](/deployments/kubernetes/realtime#agent-stt) (Helm chart 1.6.0 and later), not the standalone containers. Where a row lists Agent STT as a mode, the On-prem deployment applies to the Batch and Realtime modes only.

| Feature                                                                               | Modes           | Deployments   |
| ------------------------------------------------------------------------------------- | --------------- | ------------- |
| [Multilingual speech to text](/speech-to-text/languages#bilingual-and-multi-language-packs) | Batch, Realtime | SaaS, On-prem |
| [Alignment](/speech-to-text/batch/alignment)                                          | Batch           | SaaS          |
| [Audio events](/speech-to-text/features/audio-events)                                 | Batch, Realtime | SaaS, On-prem |
| [Audio filtering](/speech-to-text/features/audio-filtering)                           | Batch, Realtime | SaaS, On-prem |
| [Auto chapters](/speech-to-text/batch/speech-intelligence/auto-chapters)              | Batch           | SaaS          |
| [Custom dictionary](/speech-to-text/features/custom-dictionary)                       | Batch, Realtime, Agent STT | SaaS, On-prem |
| [Diarization](/speech-to-text/features/diarization)                                   | Batch, Realtime, Agent STT[^2] | SaaS, On-prem |
| [Disfluencies and word replacement](/speech-to-text/formatting#disfluencies)          | Batch, Realtime, Agent STT | SaaS, On-prem |
| [Entity Detection](/speech-to-text/features/entity-detection)                         | Batch           | SaaS          |
| [Feature discovery](/speech-to-text/features/feature-discovery)                       | Batch, Realtime | SaaS          |
| [Fetch URL](/speech-to-text/batch/input#fetch-url)                                    | Batch           | SaaS, On-Prem |
| [Language identification](/speech-to-text/batch/language-identification)              | Batch           | SaaS          |
| [Notifications](/speech-to-text/batch/notifications.md)                               | Batch           | SaaS, On-prem |
| [PII Redaction](/speech-to-text/features/pii-redaction)                               | Batch           | SaaS          |
| [Punctuation settings](/speech-to-text/formatting#punctuation)                        | Batch, Realtime | SaaS, On-prem |
| [Sentiment analysis](/speech-to-text/batch/speech-intelligence/sentiment-analysis)    | Batch           | SaaS, On-prem |
| [Smart formatting](/speech-to-text/formatting#smart-formatting)                       | Batch, Realtime | SaaS, On-prem |
| [Speaker identification](/speech-to-text/features/speaker-identification)             | Batch, Realtime, Agent STT | SaaS, On-prem[^1] |
| [Summarization](/speech-to-text/batch/speech-intelligence/summarization)              | Batch           | SaaS          |
| [Topic detection](/speech-to-text/batch/speech-intelligence/topic-detection)          | Batch           | SaaS          |
| [Tracking](/speech-to-text/batch/output#tracking-metadata)                            | Batch, Realtime | SaaS, On-prem |
| [Translation](/speech-to-text/features/translation)                                   | Batch, Realtime | SaaS, On-prem |
| [Turn detection](/speech-to-text/realtime/turn-detection)                             | Realtime        | SaaS, On-prem |

[^1]: On an on-prem deployment, batch speaker identification requires the [GPU speech-to-text container](/deployments/container/gpu-speech-to-text). Realtime speaker identification is supported on both CPU and GPU containers. See [speaker identification secrets](/deployments/container/speaker-identification).

[^2]: Agent STT supports speaker diarization only, not channel diarization.