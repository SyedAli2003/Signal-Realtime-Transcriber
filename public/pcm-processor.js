class PCMProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];

    if (input && input[0]) {
      const samples = input[0];

      // Send Float32 samples to the main thread
      this.port.postMessage(samples.slice());
    }

    return true;
  }
}

registerProcessor("pcm-processor", PCMProcessor);