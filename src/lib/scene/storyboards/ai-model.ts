import type { Scene } from "../schema";

/**
 * Hand-built "How an AI model answers" storyboard (pipeline template).
 * Steps 1-9 follow one token through the generation loop; steps 10-12 explain
 * training as a separate loop. Every number in a visual is labelled as
 * illustrative, never as a real model value.
 */
export const aiModelScene = {
  title: "How an AI model answers a prompt",
  template: "pipeline",
  nodes: [
    { id: "prompt", kind: "data", label: "Prompt", role: "The user's input text" },
    {
      id: "tokenizer",
      kind: "process",
      label: "Tokenizer",
      role: "Splits text into token pieces",
    },
    {
      id: "embeddings",
      kind: "model",
      label: "Embeddings + position",
      role: "Turns each token into a vector with order",
    },
    {
      id: "attention",
      kind: "model",
      label: "Transformer layers",
      role: "Attention mixes context into every token",
    },
    {
      id: "probabilities",
      kind: "data",
      label: "Next-token scores",
      role: "A probability for every token in the vocabulary",
    },
    {
      id: "sampler",
      kind: "process",
      label: "Sampler",
      role: "Picks one token from the probabilities",
    },
    {
      id: "output",
      kind: "data",
      label: "Response so far",
      role: "Chosen tokens appended to the input",
    },
    {
      id: "training",
      kind: "process",
      label: "Training loop",
      role: "Adjusts weights before the model answers anyone",
    },
  ],
  edges: [
    { id: "prompt-to-tokenizer", from: "prompt", to: "tokenizer", label: "text" },
    { id: "tokenizer-to-embeddings", from: "tokenizer", to: "embeddings", label: "token IDs" },
    { id: "embeddings-to-attention", from: "embeddings", to: "attention", label: "vectors" },
    { id: "attention-to-probabilities", from: "attention", to: "probabilities", label: "scores" },
    { id: "probabilities-to-sampler", from: "probabilities", to: "sampler", label: "probabilities" },
    { id: "sampler-to-output", from: "sampler", to: "output", label: "chosen token" },
    { id: "output-to-attention", from: "output", to: "attention", label: "append + repeat" },
    { id: "training-to-attention", from: "training", to: "attention", label: "learned weights" },
  ],
  steps: [
    {
      id: "s1",
      title: "Start with a prompt",
      narration:
        "You type a prompt. The model does not read words directly, so the text first travels to the tokenizer.",
      why: "A prompt has to become a sequence of tokens before the model can turn it into numbers.",
      activeNodes: ["prompt", "tokenizer"],
      packets: [{ edge: "prompt-to-tokenizer", label: "Why do tides happen?", type: "request" }],
      visual: {
        type: "headers",
        title: "Prompt · example",
        startLine: "Why do tides happen?",
        rows: [
          { name: "Input", value: "plain text" },
          { name: "Next stop", value: "tokenizer" },
        ],
        note: "Example prompt used throughout this scene.",
      },
      answerSection: "tokens",
    },
    {
      id: "s2",
      title: "Split the text into tokens",
      narration:
        "The tokenizer breaks the prompt into small pieces called tokens. A token can be a whole word, part of a word, or punctuation.",
      why: "Models work with a fixed vocabulary of tokens, not raw letters, so splitting text into those units is the first step.",
      activeNodes: ["tokenizer"],
      visual: {
        type: "tokens",
        title: "Tokens · example",
        tokens: [{ text: "Why" }, { text: "do" }, { text: "tides" }, { text: "happen" }, { text: "?" }],
        note: "Example split — real tokenizers may split these words differently.",
      },
      answerSection: "tokens",
    },
    {
      id: "s3",
      title: "Map tokens to token IDs",
      narration:
        "Each token is replaced by its ID number from the tokenizer's vocabulary. The model now works with a short list of integers.",
      why: "IDs are compact lookups: each number points to exactly one row of learned information, called an embedding.",
      activeNodes: ["tokenizer", "embeddings"],
      packets: [{ edge: "tokenizer-to-embeddings", label: "token IDs", type: "request" }],
      visual: {
        type: "tokens",
        title: "Token IDs · illustrative",
        tokens: [
          { text: "Why", id: 1042 },
          { text: "do", id: 318 },
          { text: "tides", id: 8721 },
          { text: "happen", id: 2410 },
          { text: "?", id: 30 },
        ],
        note: "Illustrative IDs — not values from a real tokenizer.",
      },
      answerSection: "tokens",
    },
    {
      id: "s4",
      title: "Attach meaning and position",
      narration:
        "Each token ID looks up a vector: a list of numbers that captures meaning. A position signal is added so the model knows word order.",
      why: "Words like “tides” need meaning and order; the same word in a different place can change the answer.",
      activeNodes: ["embeddings", "attention"],
      packets: [{ edge: "embeddings-to-attention", label: "vectors", type: "request" }],
      visual: {
        type: "vectors",
        title: "Token vectors · illustrative",
        rows: [
          { label: "Why (position 0)", values: [0.12, -0.44, 0.31, 0.08] },
          { label: "tides (position 2)", values: [0.51, 0.22, -0.18, 0.41] },
        ],
        note: "Illustrative numbers — not real model values.",
      },
      answerSection: "embeddings",
    },
    {
      id: "s5",
      title: "Attention shares context",
      narration:
        "Inside each transformer layer, attention lets every token look at other tokens and pull in the context it needs. For “tides,” the word “Why” matters.",
      why: "A word alone is ambiguous; attention combines each token with the tokens around it so the representation reflects the whole prompt.",
      activeNodes: ["attention"],
      visual: {
        type: "heatmap",
        title: "Attention weights · illustrative",
        rowLabels: ["Why", "do", "tides", "happen"],
        colLabels: ["Why", "do", "tides", "happen"],
        values: [
          [0.35, 0.1, 0.2, 0.35],
          [0.18, 0.3, 0.22, 0.3],
          [0.4, 0.08, 0.32, 0.2],
          [0.28, 0.14, 0.38, 0.2],
        ],
        note: "Illustrative weights — each row sums to about 1. Real models use many heads and layers.",
      },
      answerSection: "attention",
    },
    {
      id: "s6",
      title: "Score every next token",
      narration:
        "The final layer produces a score for every token in the vocabulary. A softmax turns those scores into probabilities that add up to 100%.",
      why: "Raw scores are hard to compare; probabilities show how plausible each possible next token is.",
      activeNodes: ["attention", "probabilities"],
      packets: [
        { edge: "attention-to-probabilities", label: "context vectors", type: "request" },
      ],
      visual: {
        type: "probabilities",
        title: "Next token after the prompt · illustrative",
        items: [
          { label: "Because", value: 0.42 },
          { label: "They", value: 0.21 },
          { label: "The", value: 0.17 },
          { label: "Water", value: 0.11 },
          { label: "Other tokens", value: 0.09 },
        ],
        note: "Illustrative probabilities that add up to 100%. Real vocabularies are much larger.",
      },
      answerSection: "next-token",
    },
    {
      id: "s7",
      title: "Choose one token",
      narration:
        "The sampler draws one token using those probabilities. “Because” has the highest chance here, but the choice is not guaranteed.",
      why: "Sampling adds variety; always taking the top token would make every answer sound stiff and repeat itself.",
      activeNodes: ["probabilities", "sampler"],
      packets: [
        { edge: "probabilities-to-sampler", label: "probability list", type: "request" },
      ],
      visual: {
        type: "probabilities",
        title: "Sampled token · illustrative",
        items: [
          { label: "Because", value: 0.42, chosen: true },
          { label: "They", value: 0.21 },
          { label: "The", value: 0.17 },
          { label: "Water", value: 0.11 },
          { label: "Other tokens", value: 0.09 },
        ],
        note: "Illustrative numbers — the sampler chose “Because” this time.",
      },
      answerSection: "next-token",
    },
    {
      id: "s8",
      title: "Append it and repeat",
      narration:
        "“Because” is added to the response and becomes part of the input. The longer sequence goes back through the model to predict the next token.",
      why: "Each new token can depend on everything written so far, so the model must re-run with the growing sequence.",
      activeNodes: ["attention", "sampler", "output"],
      packets: [
        { edge: "sampler-to-output", label: "Because", type: "request" },
        { edge: "output-to-attention", label: "grow the input", type: "request" },
      ],
      visual: {
        type: "tokens",
        title: "Response so far · illustrative",
        tokens: [
          { text: "Why", kind: "input" },
          { text: "do", kind: "input" },
          { text: "tides", kind: "input" },
          { text: "happen", kind: "input" },
          { text: "?", kind: "input" },
          { text: "Because", kind: "chosen" },
        ],
        note: "The chosen token is appended and the loop runs again.",
      },
      answerSection: "generation-loop",
    },
    {
      id: "s9",
      title: "Stop at a stop condition",
      narration:
        "The loop ends when the model emits a stop token or reaches a maximum length. Here it stops with a complete answer.",
      why: "Without a stop condition, token generation would keep going and never return control to the app.",
      activeNodes: ["sampler", "output"],
      packets: [{ edge: "sampler-to-output", label: "<|end|>", type: "success" }],
      visual: {
        type: "tokens",
        title: "Finished response · example",
        tokens: [
          { text: "Because", kind: "output" },
          { text: "the", kind: "output" },
          { text: "Moon", kind: "output" },
          { text: "'s", kind: "output" },
          { text: "gravity", kind: "output" },
          { text: "pulls", kind: "output" },
          { text: "on", kind: "output" },
          { text: "Earth", kind: "output" },
          { text: "'s", kind: "output" },
          { text: "oceans", kind: "output" },
          { text: ".", kind: "output" },
          { text: "<|end|>", kind: "special" },
        ],
        note: "Example output tokens — real responses depend on the model and prompt.",
      },
      answerSection: "generation-loop",
    },
    {
      id: "s10",
      title: "Training is a separate loop",
      narration:
        "Before the model ever answers you, training runs a different loop: predict the next token, measure the error, and adjust the weights. Those learned weights are what the transformer layers use when you chat.",
      why: "The weights that shape every answer are learned during training, which is separate from the fast forward pass used at chat time.",
      activeNodes: ["training", "attention"],
      packets: [{ edge: "training-to-attention", label: "learned weights", type: "success" }],
      answerSection: "training",
    },
    {
      id: "s11",
      title: "Training reduces the loss",
      narration:
        "Training compares the model's prediction with the correct next token and nudges each weight to reduce the error. Over many examples, the loss falls.",
      why: "Lower loss means better next-token predictions; you pay this expensive cost during training, not on every answer.",
      activeNodes: ["training"],
      visual: {
        type: "line",
        title: "Training loss · illustrative",
        series: [
          {
            label: "Loss",
            points: [
              { x: 1, y: 2.4 },
              { x: 2, y: 1.9 },
              { x: 3, y: 1.55 },
              { x: 4, y: 1.3 },
              { x: 5, y: 1.14 },
              { x: 6, y: 1.05 },
            ],
          },
        ],
        xLabel: "Training step",
        yLabel: "Loss",
        note: "Illustrative curve — not real model values.",
      },
      answerSection: "training",
    },
    {
      id: "s12",
      title: "Two loops, one model",
      narration:
        "When you chat, the model skips weight updates and repeats the forward token loop, using the weights training produced.",
      why: "Training changes the weights; answering only runs the forward pass and repeats until a stop condition.",
      activeNodes: ["training", "attention", "output"],
      visual: {
        type: "comparison",
        title: "Training vs. answering",
        columns: ["Training", "Answering"],
        rows: [
          { label: "Goal", cells: ["Reduce prediction error", "Produce the next token"] },
          { label: "Weights", cells: ["Updated after each batch", "Frozen, only read"] },
          { label: "Loop", cells: ["Many passes over data", "One forward pass per token"] },
          { label: "Cost", cells: ["Large, done ahead of time", "Small, runs on each request"] },
        ],
        note: "Same transformer blocks, two very different jobs.",
      },
      answerSection: "training",
    },
  ],
} satisfies Scene;
