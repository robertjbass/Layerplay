package app.layerplay.routes;

import java.util.Random;

// 48 kHz mono. One instance per playback stream. The capture thread owns all
// filter state. The backing writer publishes only the frames actually queued.
final class AcousticEcho {
    static final int CHECK = 28800; // 600 ms before a manual count-in
    private static final int MASK = 65535, TAPS = 256, MAX_DELAY = 14400;
    private final short[] output = new short[MASK + 1];
    private final float[] history = new float[TAPS * 2], weights = new float[TAPS];
    private final short[] recent = new short[4096];
    private final byte[] wav;
    private final boolean loop, stream;
    private volatile long published;
    private final long origin;
    final int prefix;
    private int lag = -1, cursor, retries, acquiredAt;
    private float energy;
    private double best;
    private int bestLag;

    AcousticEcho(byte[] wav, boolean loop, boolean stream, long origin, boolean probe) {
        this.wav = wav;
        this.loop = loop;
        this.stream = stream;
        this.origin = origin;
        prefix = probe ? CHECK : 0;
    }

    // A quiet, tapered broadband burst gives the filter a known signal to
    // learn from before any guitar is played. It is never part of a loop.
    static short[] probe() {
        short[] samples = new short[CHECK];
        Random r = new Random(4817);
        int start = 2400, end = 12960;
        for (int i = start; i < end; i++) {
            double fade = Math.min(1, Math.min(i-start, end-i) / 960.0);
            samples[i] = (short) ((r.nextDouble()*2-1) * 4500 * fade);
        }
        return samples;
    }

    static short attenuate(int sample) {
        return (short) (sample * 0.42f);
    }

    void publish(short[] samples, int count) {
        long start = published;
        for (int i = 0; i < count; i++) output[(int)(start+i) & MASK] = samples[i];
        published = start + count;
    }

    private int reference(int frame) {
        if (frame < 0) return 0;
        if (stream) {
            long end = published;
            return frame >= end || frame < end - output.length ? 0 : output[frame & MASK];
        }
        int n = (wav.length - 44) / 2;
        if (frame >= n) {
            if (!loop) return 0;
            frame = prefix + (frame-prefix) % (n-prefix);
        }
        int i = 44 + frame * 2;
        return (wav[i] & 255) | (wav[i+1] << 8);
    }

    // Compare the same 1,024 probe frames at every possible sample delay.
    // Spread this search over the incoming blocks rather than stalling audio.
    private void match(int frame) {
        int delay = frame - 4863;
        if (delay < 0 || delay > MAX_DELAY) return;
        double xx = 0, yy = 0, xy = 0;
        for (int i = 0; i < 1024; i += 4) {
            float x = reference(4863-i), y = recent[(frame-i)&4095];
            xx += x*x; yy += y*y; xy += x*y;
        }
        double score = xy*xy / (xx*yy+1);
        if (score > best && yy > 256*16*16) { best = score; bestLag = delay; }
        if (best > 0.055 && delay > bestLag+480) lag = Math.max(0,bestLag-32);
    }

    // Instant punch-ins do not play a probe. Acquire only on a strong match
    // to actual speaker audio, never by assuming the input is all echo.
    private void acquire(int frame) {
        if (frame < 2880 || frame % 4800 != 2880 || retries >= 8) return;
        double signal = 0, speaker = 0;
        for (int i=0;i<2400;i+=13) {
            float x=reference(frame-i), y=recent[(frame-i)&4095];
            speaker+=x*x; signal+=y*y;
        }
        if (speaker<1e6 || signal<1e5) return;
        double peak = 0;
        int offset = 0;
        for (int d=0; d<=Math.min(MAX_DELAY,frame-2400); d++) {
            double xy=0, xx=0, yy=0;
            for (int i=0; i<2400; i+=13) {
                // Whiten periodic notes so a different cycle does not win the lag search.
                float x=reference(frame-d-i)-reference(frame-d-i-1);
                float y=recent[(frame-i)&4095]-recent[(frame-i-1)&4095];
                xx+=x*x; yy+=y*y; xy+=x*y;
            }
            double score=xy*xy/(xx*yy+1);
            if (score>peak && xx>1e6 && yy>1e5) { peak=score; offset=d; }
        }
        retries++;
        if (peak>0.20) { lag=Math.max(0,offset-32); acquiredAt=frame; }
    }

    // Normalized least mean squares. Train rapidly on the check, then freeze
    // during double talk. Reject predictions that increase block energy.
    private final float[] prediction = new float[480];
    private final float[] saved = new float[TAPS];
    void process(byte[] raw, byte[] clean, int bytes, long absolute) {
        int first = (int)(absolute-origin);
        int count=bytes/2;
        System.arraycopy(raw,0,clean,0,bytes);
        boolean training = first < prefix;
        boolean adapt = training || (prefix==0 && first < acquiredAt+14400);
        if (adapt) System.arraycopy(weights,0,saved,0,TAPS);
        double dry=0, wet=0;
        for (int i=0; i<count; i++) {
            int frame=first+i;
            int sample=(raw[i*2]&255) | (raw[i*2+1]<<8);
            recent[frame&4095]=(short)sample;
            dry+=(double)sample*sample;
            if (lag<0) {
                if (training) match(frame);
                else if (prefix==0) acquire(frame);
            }
            float estimate=0;
            if (lag>=0) {
                float x=reference(frame-lag);
                cursor=(cursor-1)&(TAPS-1);
                float old=history[cursor];
                energy=Math.max(0,energy+x*x-old*old);
                history[cursor]=history[cursor+TAPS]=x;
                for (int j=0;j<TAPS;j++) estimate+=weights[j]*history[cursor+j];
                if (adapt && energy>1e6f) {
                    float gain=(training ? 0.55f : 0.2f)*(sample-estimate)/(energy+1e7f);
                    for (int j=0;j<TAPS;j++) weights[j]+=gain*history[cursor+j];
                }
            }
            prediction[i]=sample-estimate;
            wet+=(double)prediction[i]*prediction[i];
        }
        if (wet>dry*1.01 || !Double.isFinite(wet)) {
            if (adapt) System.arraycopy(saved,0,weights,0,TAPS);
            return;
        }
        // On instant starts, never retain updates from a guitar-dominated block.
        if (!training && adapt && first > acquiredAt+1440 && wet > dry*0.45)
            System.arraycopy(saved,0,weights,0,TAPS);
        if (training || lag<0) return;
        for (int i=0;i<count;i++) {
            int value=Math.min(32767,Math.max(-32768,Math.round(prediction[i])));
            clean[i*2]=(byte)value;
            clean[i*2+1]=(byte)(value>>8);
        }
    }
}
