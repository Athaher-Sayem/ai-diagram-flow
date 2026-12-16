# How an AI model answers — storyboard (pipeline template)

This table is the source storyboard for the hand-built AI-model example. The scene is saved in `src/lib/scene/storyboards/ai-model.ts` and plays without calling the AI. Every number shown in a visual is labelled as illustrative, never as a real model value.

**Blocks:** Prompt (data), Tokenizer (process), Embeddings + position (model), Transformer layers (model), Next-token scores (data), Sampler (process), Response so far (data), Training loop (process). The generation blocks form a forward pipeline; the training block sits apart and only lights up in steps 10–12.

| # | Step title | On stage | What moves | Why (side panel) | Visual |
| --- | --- | --- | --- | --- | --- |
| 1 | Start with a prompt | Prompt and tokenizer enter | `Why do tides happen?` → tokenizer | A prompt has to become a sequence of tokens before the model can turn it into numbers. | Prompt example card. |
| 2 | Split the text into tokens | Tokenizer active | Nothing moves; the text is split | Models work with a fixed vocabulary of tokens, not raw letters, so splitting text into those units is the first step. | Token chips: Why, do, tides, happen, ? |
| 3 | Map tokens to token IDs | Tokenizer and embeddings active | `token IDs` → embeddings | IDs are compact lookups: each number points to exactly one row of learned information, called an embedding. | Token chips with illustrative IDs. |
| 4 | Attach meaning and position | Embeddings and transformer active | `vectors` → transformer layers | Words like “tides” need meaning and order; the same word in a different place can change the answer. | Vector bars for two tokens, marked illustrative. |
| 5 | Attention shares context | Transformer active | Nothing moves; context is mixed inside the layer | A word alone is ambiguous; attention combines each token with the tokens around it so the representation reflects the whole prompt. | 4×4 attention heatmap, marked illustrative. |
| 6 | Score every next token | Transformer and next-token scores active | `context vectors` → scores | Raw scores are hard to compare; probabilities show how plausible each possible next token is. | Probability bars (Because 42%, They 21%, The 17%, Water 11%, Other 9%), marked illustrative. |
| 7 | Choose one token | Scores and sampler active | `probability list` → sampler | Sampling adds variety; always taking the top token would make every answer sound stiff and repeat itself. | Same probability bars with Because chosen. |
| 8 | Append it and repeat | Sampler, response, transformer active | `Because` → response, then `grow the input` → transformer | Each new token can depend on everything written so far, so the model must re-run with the growing sequence. | Token chips with Because appended as the chosen token. |
| 9 | Stop at a stop condition | Sampler and response active | `<\|end\|>` → response | Without a stop condition, token generation would keep going and never return control to the app. | Finished response token chips ending in `<\|end\|>`. |
| 10 | Training is a separate loop | Training loop enters and links to the transformer layers | `learned weights` → transformer layers | The weights that shape every answer are learned during training, which is separate from the fast forward pass used at chat time. | None (focus on the separate loop and the hand-off). |
| 11 | Training reduces the loss | Training loop active | Nothing moves; training adjusts weights | Lower loss means better next-token predictions; you pay this expensive cost during training, not on every answer. | Line chart of an illustrative loss curve falling over six training steps. |
| 12 | Two loops, one model | Training loop, transformer layers and response so far active; the rest of the diagram stays visible, dimmed | Nothing moves; recap comparison | Training changes the weights; answering only runs the forward pass and repeats until a stop condition. | Comparison table: Training vs. Answering (goal, weights, loop, cost). |

**Notes**

- Steps 1–9 are the answering loop; training is explained only as a separate loop in steps 10–12.
- The code panel stays empty for this scene because no code causes what is on screen; the visuals carry the detail instead.
