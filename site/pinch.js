export const touching=c=>c.left<=.32;
export const released=c=>c.left>=.48;

// Lock on approach, before the index curls down. Open again to resume movement.
export class Approach{
  reset(){this.last=null;this.until=0}
  hold(c,t){
    const last=this.last;
    this.last=c.left;
    if(c.left>.92||c.left>(last??0)+.08)this.until=0;
    else if(last!=null&&last-c.left>.085&&c.left<.89)this.until=t+75;
    return t<this.until;
  }
}
