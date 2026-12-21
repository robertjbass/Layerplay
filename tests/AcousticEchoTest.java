package app.layerplay.routes;

import java.util.Random;

public class AcousticEchoTest {
    static void run(int delay, boolean stream, boolean check, boolean silent) {
        int n = 48000 * 4;
        short[] output = new short[n];
        if (check) System.arraycopy(AcousticEcho.probe(),0,output,0,AcousticEcho.CHECK);
        Random r=new Random(55);
        for(int i=AcousticEcho.CHECK; i<n; i++) {
            int t=i%24000;
            int strum=(int)(9000*Math.exp(-t/6000.)*(Math.sin(i*.043)+.7*Math.sin(i*.089)+.4*Math.sin(i*.192)));
            int pulse=(int)(8000*Math.exp(-t/500.)*Math.sin(i*.174));
            output[i]=AcousticEcho.attenuate(strum+pulse+r.nextInt(2000)-1000);
        }
        byte[] wav=new byte[44+n*2];
        for(int i=0;i<n;i++){wav[44+2*i]=(byte)output[i];wav[45+2*i]=(byte)(output[i]>>8);}
        AcousticEcho filter=new AcousticEcho(wav,false,stream,0,check);
        double before=0,after=0,voice=0;
        byte[] mic=new byte[960],clean=new byte[960];
        short[] block=new short[480];
        for(int start=0; start<n;start+=480) {
            System.arraycopy(output,start,block,0,480);
            if(stream) filter.publish(block,480);
            for(int j=0;j<480;j++){
                int i=start+j,at=i-delay;
                double bleed=at<180||silent?0: .42*output[at]-.26*output[at-3]+.14*output[at-51]+.08*output[at-180];
                int y=(int)(bleed+guitar(i)+r.nextInt(15)-7);
                mic[2*j]=(byte)y;mic[2*j+1]=(byte)(y>>8);
            }
            filter.process(mic,clean,960,start);
            for(int j=0;j<480;j++){
                int i=start+j;
                if(i<72000) continue;
                int x=(mic[2*j]&255)|(mic[2*j+1]<<8),y=(clean[2*j]&255)|(clean[2*j+1]<<8);
                if(silent && x!=y) throw new AssertionError("unrelated guitar changed");
                double g=guitar(i);
                before+=Math.pow(x-g,2); after+=Math.pow(y-g,2); voice+=g*g;
            }
        }
        double db=10*Math.log10(before/after);
        System.out.printf("delay %d stream %b check %b silent %b reduction %.2f dB%n",delay,stream,check,silent,db);
        if(!silent && db < (check?12:3)) throw new AssertionError("excess residual");
    }
    static double guitar(int i){return i<60000 ? 0 : 5200*Math.sin(i*.065)*Math.exp(-(i%17000)/9000.);}
    public static void main(String[] args){
        run(2100,false,true,false);
        run(7123,true,true,false);
        run(12245,true,true,false);
        run(3960,true,true,true);
        run(3120,true,false,false);
    }
}
