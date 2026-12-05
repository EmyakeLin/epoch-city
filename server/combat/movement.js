/* The simulation owns the arena. A walking actor reserves the whole swept step,
   including the two shoulders of a diagonal, until it reaches the next cell. */
(function(root){
  "use strict";
  const directions=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]];
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

  function create(actors,settings){
    const {columns,rows,spacing,originX,originY}=settings;
    if(![columns,rows].every(n=>Number.isInteger(n)&&n>0) ||
       ![spacing,settings.pulseMs,settings.pace,settings.second].every(n=>Number.isFinite(n)&&n>0) ||
       !Number.isFinite(settings.reach) || settings.reach<spacing)throw new RangeError("Invalid arena dimensions, movement speed or reach");
    const cells=Array.from({length:columns*rows},(_,id)=>{
      const col=id%columns,row=Math.floor(id/columns);
      return {id,col,row,x:originX+col*spacing,y:originY+row*spacing};
    });
    const at=(col,row)=>col>=0 && col<columns && row>=0 && row<rows ? cells[row*columns+col] : null;
    for(const cell of cells){
      cell.edges=[];
      for(const [dx,dy] of directions){
        const to=at(cell.col+dx,cell.row+dy);
        if(!to)continue;
        const swept=[cell.id,to.id];
        if(dx && dy)swept.push(at(cell.col+dx,cell.row).id,at(cell.col,cell.row+dy).id);
        cell.edges.push({to,swept,length:distance(cell,to)});
      }
    }
    const sides=[...new Set(actors.map(a=>a.team))];
    const occupied=new Set();
    for(const a of actors){
      const team=actors.filter(b=>b.team===a.team),index=team.indexOf(a);
      const homeCol=sides.indexOf(a.team)%2===0 ? Math.floor(columns/4) : Math.floor(columns*3/4);
      const homeRow=Math.round((index+.5)*(rows-1)/team.length);
      const wanted=a.spawn ? at(...a.spawn) : at(homeCol,homeRow);
      if(!wanted || (a.spawn && occupied.has(wanted.id)))throw new RangeError("Invalid or occupied deployment for "+a.id);
      const home=nearestFree(wanted,occupied);
      if(!home)throw new RangeError("Arena has no free deployment cells");
      occupied.add(home.id);
      a.body={cell:home,home,step:null,exit:null,heading:{x:sides.indexOf(a.team)%2===0?1:-1,y:0}};
    }
    function nearestFree(wanted,blocked){
      if(!blocked.has(wanted.id))return wanted;
      return cells.filter(c=>!blocked.has(c.id)).sort((a,b)=>distance(a,wanted)-distance(b,wanted)||a.id-b.id)[0];
    }
    function position(a,time){
      const {cell,step,exit}=a.body;
      if(exit)return {...exit.point};
      if(!step)return {x:cell.x,y:cell.y};
      const t=Math.max(0,Math.min(1,(time-step.start)/(step.end-step.start)));
      return {x:cell.x+(step.to.x-cell.x)*t,y:cell.y+(step.to.y-cell.y)*t};
    }
    function destination(a){return a.body.step?.to || a.body.cell;}
    function inReach(a,b,time){
      return distance(position(a,time),position(b,time))<=settings.reach &&
        distance(destination(a),destination(b))<=settings.reach;
    }
    function reservations(except,time){
      const blocked=new Set();
      for(const a of actors){
        if(a===except || a.retreated && (!a.body.exit || a.body.exit.until<=time))continue;
        for(const id of a.body.step?.swept || [a.body.cell.id])blocked.add(id);
      }
      return blocked;
    }
    // A* searches for any free cell inside attack range. Other agents and their
    // in-flight steps are obstacles. Only the first edge is committed per search.
    function approach(from,target,blocked){
      const heuristic=c=>Math.max(0,distance(c,target)-settings.reach);
      const queue=[{cell:from,cost:0,score:heuristic(from),first:null}];
      const costs=new Map([[from.id,0]]);
      while(queue.length){
        let best=0;
        for(let i=1;i<queue.length;i++)if(queue[i].score<queue[best].score)best=i;
        const [current]=queue.splice(best,1);
        if(costs.get(current.cell.id)!==current.cost)continue;
        if(heuristic(current.cell)===0)return current.first;
        for(const edge of current.cell.edges){
          if(edge.swept.some(id=>blocked.has(id)))continue;
          const cost=current.cost+edge.length;
          if(cost>=(costs.get(edge.to.id)??Infinity))continue;
          costs.set(edge.to.id,cost);
          queue.push({cell:edge.to,cost,score:cost+heuristic(edge.to),first:current.first||edge});
        }
      }
      return null;
    }
    function face(a,from,to){
      const d=distance(from,to);
      if(d)a.body.heading={x:(to.x-from.x)/d,y:(to.y-from.y)/d};
    }
    function tick(time,targetOf,mobility){
      for(const a of actors){
        const step=a.body.step;
        if(!a.retreated && step && time>=step.end){a.body.cell=step.to;a.body.step=null;}
      }
      let pending=false;
      for(const a of actors){
        if(a.retreated || a.hp<=0)continue;
        if(a.body.step){pending=true;continue;}
        const b=targetOf(a);
        if(!b || a===b || b.retreated || b.hp<=0)continue;
        face(a,a.body.cell,position(b,time));
        if(inReach(a,b,time))continue;
        pending=true;
        const edge=approach(a.body.cell,destination(b),reservations(a,time));
        if(!edge)continue;
        const duration=Math.ceil(edge.length*settings.second/(settings.pace*mobility(a)));
        a.body.step={...edge,start:time,end:time+duration};
        face(a,a.body.cell,edge.to);
      }
      return pending;
    }
    function depart(a,time){
      a.body.exit={point:position(a,time),until:time+settings.exitMs};
    }
    function respawn(a,time){
      const cell=nearestFree(a.body.home,reservations(a,time));
      if(!cell)return false;
      a.body.cell=cell;a.body.step=null;a.body.exit=null;return true;
    }
    return {position,inReach,tick,depart,respawn,distance:(a,b,time)=>distance(position(a,time),position(b,time))};
  }
  root.CombatMovement={create};
  if(typeof module==="object" && module.exports)module.exports=root.CombatMovement;
})(globalThis);
