---
"@craftorio/contract": patch
"@craftorio/engine": patch
"@craftorio/shared": patch
"@craftorio/ui-kit": patch
"@craftorio/front-ai": patch
"@craftorio/front-build": patch
---

Automatic retrospectives (#785): an answer cut by the model's output limit is asked once more, shorter, without counting as a second turn, so its proposal still reaches the learnings inbox (or, cut twice, what it wrote shows there as a partial analysis); the retrospective runs on Sonnet with twice the output room and asks for compact proposals; a failed one is a small note on its Run screen, offers no Resume and stays out of the sidebar's run queue.
