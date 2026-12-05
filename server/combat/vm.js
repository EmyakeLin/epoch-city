/* Postfix rule programs. No eval, shared operand stack or ambient game state. */
(function (root) {
  "use strict";

  const pure = {
    ADD: (a, b) => a + b, SUB: (a, b) => a - b, MUL: (a, b) => a * b,
    DIV: (a, b) => a / b, MIN: Math.min, MAX: Math.max, ROUND: Math.round, ABS: Math.abs,
    FLOOR: Math.floor, CEIL: Math.ceil, GT: (a, b) => a > b, LT: (a, b) => a < b,
    EQ: (a, b) => a === b, AND: (a, b) => a && b, OR: (a, b) => a || b, NOT: a => !a
  };

  // Every host word specifies how many operands it consumes and whether it returns a receipt.
  function create(words = {}) {
    const dict = Object.fromEntries(Object.entries(pure).map(([name, fn]) =>
      [name, { take: fn.length, gives: 1, run: (_, ...args) => fn(...args) }]));
    Object.assign(dict, words);

    function assemble(tokens, results, names) {
      const tape = [];
      function block(code, depth) {
        for (const token of code) {
          const [op, arg, other] = Array.isArray(token) ? token :
            typeof token === "string" ? [token] : ["lit",token];
          const need = n => {if (depth < n) throw Error("Stack underflow at " + op);};
          if (op === "lit") {tape.push({op,arg});depth++;continue;}
          if (op === "get") {tape.push({op,path:arg.split(".")});depth++;continue;}
          if (op === "if") {
            need(1);depth--;
            const branch={op:"branch"},skip={op:"jump"};
            tape.push(branch);
            const yes=block(arg,depth);
            tape.push(skip);branch.to=tape.length;
            const no=block(other||[],depth);
            if(yes!==no)throw Error("IF branches leave different stack depths");
            skip.to=tape.length;depth=yes;continue;
          }
          if(names && ["call","goto","fork","each"].includes(op)){
            const name=op==="each"?other:arg;
            if(!names.has(name))throw Error("Unknown pipeline: "+name);
            if(op==="goto"&&depth!==0)throw Error("Tail jump with live operands");
            if(op==="each"){need(1);depth--;}
            tape.push({op,arg,name});continue;
          }
          if(names && ["set","wait","return"].includes(op)){
            if(op==="return"){if(depth!==0)throw Error("Return with live operands");}
            else {need(1);depth--;}
            tape.push({op,arg});continue;
          }
          const w=dict[op];
          if(!Object.hasOwn(dict,op))throw Error("Unknown word: "+op);
          need(w.take);depth+=w.gives-w.take;tape.push({op:"word",name:op,word:w});
        }
        return depth;
      }
      const depth=block(tokens,0);
      if(depth!==results)throw Error("Wrong number of rule results: "+depth);
      return tape;
    }
    function runner(tapes, suspend, trace) {
      function start(name,locals) {
        const stack=[], calls=[];
        let pc=0, stage=name;
        function resume(){
          let fuel=100000;
          while(fuel-->0){
            const i=tapes[stage][pc++];
            if(!i || i.op==="return"){
              if(!calls.length)return stack.pop();
              [stage,pc]=calls.pop();continue;
            }
            if(trace)trace(stage,pc-1,i.name||i.op,locals);
            switch(i.op){
              case "lit": stack.push(i.arg);break;
              case "get": {
                let v=locals;for(const key of i.path)v=v[key];
                if(v===undefined)throw Error("Missing rule input: "+i.path.join("."));
                stack.push(v);break;
              }
              case "set": locals[i.arg]=stack.pop();break;
              case "branch": if(!stack.pop())pc=i.to;break;
              case "jump": pc=i.to;break;
              case "call": calls.push([stage,pc]);stage=i.name;pc=0;break;
              case "goto": stage=i.name;pc=0;break;
              case "fork": start(i.name,{...locals});break;
              case "each": for(const v of stack.pop())start(i.name,{...locals,[i.arg]:v});break;
              case "wait": {
                const delay=stack.pop();
                if(!Number.isFinite(delay)||delay<0)throw Error("Invalid WAIT in "+stage);
                suspend(delay,resume);return;
              }
              case "word": {
                const w=i.word,args=stack.splice(stack.length-w.take,w.take);
                const receipt=w.run(locals,...args);
                if(w.gives)stack.push(receipt);
                break;
              }
            }
          }
          throw Error("Pipeline failed to yield: "+stage);
        }
        return resume();
      }
      return start;
    }
    function compile(code,results=0){
      const run=runner({expression:assemble(code,results,null)});
      return frame=>run("expression",frame);
    }
    function link(programs,suspend,trace){
      const names=new Set(Object.keys(programs));
      const tapes=Object.fromEntries(Object.entries(programs).map(([name,code])=>{
        try{return [name,assemble(code,0,names)];}
        catch(e){throw Error(name+" · "+e.message);}
      }));
      return runner(tapes,suspend,trace);
    }
    return {compile,link};
  }
  root.CombatVM = { create };
  if (typeof module === "object" && module.exports) module.exports = root.CombatVM;
})(globalThis);
