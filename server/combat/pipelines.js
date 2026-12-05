/* Authored timeline. WAIT suspends the actual VM frame. CALL shares its locals;
   FORK and EACH start independent frames. Jumps below are data, not JS callbacks. */
(function(root){
  "use strict";
  const get=key=>["get",key], set=key=>["set",key], lit=v=>["lit",v];
  const call=name=>["call",name], go=name=>["goto",name], fork=name=>["fork",name];
  const each=(field,name)=>["each",field,name];
  const when=(condition,yes,no=[])=>[...condition,["if",yes,no]];
  const stop=[["return"]];
  const unless=(...condition)=>when(condition,[],stop);
  const A=get("a"),B=get("b"),X=get("x"),D=get("decl"),H=get("action");
  const waitFor=key=>[get(key),["wait"]];
  const hook=(name,action,other)=>[action,other,lit(name),"FIRE_HOOK"];
  const programs={
    scan:[
      "FLUSH_DEATHS",...unless("RUNNING"),"ACTORS",each("a","decide"),
      "ACTORS",each("a","observe"),call("victory")
    ],
    victory:[...unless("RUNNING","NO_EXCHANGES","AND","SURVIVING_TEAMS",1,"GT","NOT","AND"),"ACTORS",each("a","endParticipant"),"END_BATTLE"],
    endParticipant:[...unless(A,"ALIVE"),A,"CLEAR_DECL",A,"CLEAR_QUEUE",A,"LEAVE_ENCOUNTER",...when([A,"HAS_REST","NOT"],[fork("startRest")])],
    slotInput:[...when([get("a.broken"),A,"FREE","AND"],[get("slot"),"RECOVERY_CHOICE",set("choice"),go("recover")],["SIGNAL_SCAN"])],
    decide:[
      ...unless(A,"ALIVE"),...unless(A,"FREE"),
      ...when([A,"WITHDRAWING"],[A,"TACTICAL_EXIT",...stop]),
      ...unless(A,"HAS_DECL","NOT"),...when([A,"READY","NOT"],[get("a.readyAt"),"WAKE_AT",...stop]),A,"MARK_READY",
      ...unless(A,"CAN_INITIATE"),"NEW_RANKING",set("ranking"),"ACTORS",each("candidate","considerOpponent"),
      get("ranking.seen.target"),set("b"),
      ...when([B,"EXISTS"],[go("declare")],[get("ranking.any.target"),A,"SET_SCOUT",
        ...when([get("ranking.any.target"),"EXISTS"],["NAVIGATE"])])
    ],
    considerOpponent:[
      A,get("candidate"),"MAY_DECLARE",["if",[
        A,get("candidate"),"DISTANCE",set("distance"),
        A,get("candidate"),get("distance"),"RANK_TARGET",set("rank"),
        get("ranking.any"),get("candidate"),get("rank"),get("distance"),"OFFER_TARGET",
        ...when([get("distance"),get("arena.sight"),get("arena.reach"),"MAX","GT","NOT"],
          [get("ranking.seen"),get("candidate"),get("rank"),get("distance"),"OFFER_TARGET"])
      ]]
    ],
    declare:[
      A,B,"INTERCEPT_TARGET",set("b"),A,B,"DECLARE_DELAY",set("delay"),
      A,B,get("delay"),"ISSUE_DECL",set("decl"),
      A,B,lit("outgoing"),"TOUCH_ENCOUNTER",B,A,lit("incoming"),"TOUCH_ENCOUNTER","NAVIGATE",
      ...waitFor("delay"),go("mature")
    ],
    mature:[
      ...unless(A,D,"OWNS_DECL"),
      ...when([B,D,"SAME_DEPLOYMENT","NOT"],[go("cancelDeclaration")]),
      ...when([A,B,"WITHIN_PURSUIT","NOT"],[go("cancelDeclaration")]),
      ...when([A,B,"IN_REACH","NOT"],["NAVIGATE",...waitFor("arena.pulseMs"),go("mature")]),
      A,"PICK_SKILL",set("choice"),
      ...when([get("choice"),"EXISTS","NOT"],[A,"CLEAR_DECL","SIGNAL_SCAN",go("cooldown")]),
      ...when([get("choice"),"IS_RECOVERY"],[go("recover")]),
      B,"PASSIVE",set("passive"),A,B,"CONSUME_AMBUSH",set("ambush"),
      ...when([B,"FREE","NOT"],[go("lateDeclaration")]),
      ...when([B,get("ambush"),"UNOPPOSED"],[go("oneSided")]),
      B,"PICK_SKILL",set("reply"),
      ...when([get("reply"),"EXISTS","NOT"],[go("oneSided")]),
      ...when([get("reply"),"IS_RECOVERY"],[fork("defenderRecovery"),go("oneSided")]),
      A,B,"TRY_PAIR",set("x"),
      ...when([X,"EXISTS","NOT"],[go("lateDeclaration")]),
      A,get("choice"),B,X,"COMMIT_SKILL",set("left"),
      B,get("reply"),A,X,"COMMIT_SKILL",set("right"),
      get("right"),get("passive"),"SET_PASSIVE",X,get("ambush"),"ANNOUNCE_ENGAGE","SIGNAL_SCAN",
      ...waitFor("rules.engageMs"),go("clash")
    ],
    lateDeclaration:[go("oneSided")],
    cancelDeclaration:[A,"CLEAR_DECL","SIGNAL_SCAN"],
    defenderRecovery:[B,set("a"),get("reply"),set("choice"),go("recover")],
    recover:[
      A,A,"LOCK_SINGLE",set("x"),A,get("choice"),A,X,"COMMIT_SKILL",set("action"),
      A,X,"RESTORE_BALANCE","SIGNAL_SCAN",...waitFor("rules.engageMs"),true,set("performed"),go("finish")
    ],
    oneSided:[
      A,B,"LOCK_SINGLE",set("x"),A,get("choice"),B,X,"COMMIT_SKILL",set("action"),
      X,get("ambush"),"ANNOUNCE_ENGAGE","SIGNAL_SCAN",0,set("index"),...waitFor("rules.engageMs"),go("attack")
    ],
    clash:[
      ...when([X,"VALID_EXCHANGE","NOT"],[go("interrupt")]),
      ...when([get("x.source"),get("x.target"),"WITHIN_PURSUIT","NOT"],[go("interrupt")]),
      ...when([A,B,"IN_REACH","NOT"],["NAVIGATE",...waitFor("arena.pulseMs"),go("clash")]),
      get("left"),set("side"),call("scoreSide"),get("result"),set("l"),
      get("right"),set("side"),call("scoreSide"),get("result"),set("r"),
      get("l.score"),get("r.score"),"EQ",["if", [lit(null),set("win")],
        [...when([get("l.score"),get("r.score"),"GT"],
          [get("left"),set("win"),get("right"),set("lost"),get("l"),set("roll")],
          [get("right"),set("win"),get("left"),set("lost"),get("r"),set("roll")])]],
      "REPORT_CLASH",...when([get("win"),"EXISTS","NOT"],[go("tie")]),
      X,"RESET_TIES",get("lost"),"SHATTER_FIRST",get("lost"),"RELEASE_ROLL",
      ...hook("shattered",get("lost"),get("win.actor")),...hook("clashLost",get("lost"),get("win.actor")),
      get("win"),get("roll"),"LOCK_ROLL",...hook("clashWon",get("win"),get("lost.actor")),
      "FLUSH_DEATHS",...when([get("lost"),"DICE_LEFT"],[...waitFor("rules.clashMs"),go("clash")]),
      get("lost"),get("win.actor"),get("roll.score"),"SKILL_LOST",get("win"),set("action"),
      get("action.actor"),"MARK_ATTACKING",0,set("index"),...waitFor("rules.clashMs"),go("attack")
    ],
    scoreSide:[...when([get("side.locked"),"EXISTS"],[get("side.locked"),set("result")],
      [get("side"),get("side"),"POOL","SCORE_POOL",set("result")])],
    tie:[
      get("left"),"RELEASE_ROLL",get("right"),"RELEASE_ROLL",X,"COUNT_TIE",get("rules.maxConsecutiveTies"),"LT",
      ["if",[...waitFor("rules.clashMs"),go("clash")],
        [X,"REPORT_STALEMATE",...waitFor("rules.clashMs"),true,set("performed"),go("finish")]]
    ],
    attack:[
      ...when([X,"VALID_EXCHANGE","NOT"],[go("interrupt")]),
      ...when([get("x.source"),get("x.target"),"WITHIN_PURSUIT","NOT"],[go("interrupt")]),
      X,H,"OPPONENT",set("other"),
      ...when([get("action.actor"),get("other"),"IN_REACH","NOT"],["NAVIGATE",...waitFor("arena.pulseMs"),go("attack")]),
      call("strike"),"FLUSH_DEATHS",
      get("index"),1,"ADD",set("index"),
      ...when([get("performed"),X,"VALID_EXCHANGE","AND",get("index"),H,"DICE_COUNT","LT","AND"],
        [...waitFor("rules.hitMs"),go("attack")],[...waitFor("rules.hitMs"),go("finish")])
    ],
    strike:[
      false,set("performed"),...hook("attackDie",H,get("other")),
      ...unless(get("action.actor"),"ALIVE",get("other"),"ALIVE","AND"),
      H,get("index"),"ROLL_HIT",set("rolled"),get("action.actor"),"CHECK_CRIT",set("critical"),
      H,get("other"),get("rolled"),get("critical"),"DAMAGE_ZONES",set("zones"),
      get("rolled.final"),get("zones.multiplier"),"MUL",set("damage"),
      get("rolled.final"),get("action.actor"),"SHOCK_FACTOR","MUL",set("shock"),
      "REPORT_HIT",H,get("other"),get("damage"),"DAMAGE_HP",get("other"),get("shock"),"DAMAGE_BALANCE",
      ...when([get("other"),"ALIVE"],[H,get("other"),get("index"),get("rolled"),"HIT_HOOK"]),true,set("performed")
    ],
    interrupt:[false,set("performed"),go("finish")],
    finish:[
      ...unless(X,"CLOSE_EXCHANGE"),get("x.actions"),each("action","releaseParticipant"),
      call("victory"),"SIGNAL_SCAN"
    ],
    releaseParticipant:[
      get("action.actor"),set("a"),...unless(A,X,"RELEASE_SLOT"),...unless(A,"ALIVE"),
      X,H,"OPPONENT",set("other"),"REPORT_FINISH",
      ...when([get("performed")],[...hook("finish",H,get("other")),A,get("action.skill.actionCost"),"SPEND_ACTION_GRID","FLUSH_DEATHS"]),
      ...unless(A,"ALIVE"),...when([A,"WITHDRAWING"],[A,"TACTICAL_EXIT",...stop]),go("cooldown")
    ],
    cooldown:[A,"RECOVERY_DELAY",set("delay"),A,get("delay"),"BEGIN_COOLDOWN",
      ...waitFor("delay"),"SIGNAL_SCAN"],
    observe:[
      ...unless(A,"ALIVE",A,"IN_COMBAT","AND"),
      ...when([A,"HAS_THREAT"],[A,"CLEAR_QUIET",...stop]),
      ...unless(A,"QUIET_PENDING","NOT"),
      A,"START_QUIET",set("ticket"),...waitFor("rules.disengageMs"),
      ...unless(A,get("ticket"),"OWNS_QUIET"),...unless(A,"HAS_THREAT","NOT"),
      A,"LEAVE_ENCOUNTER",fork("startRest"),"SIGNAL_SCAN"
    ],
    startRest:[
      A,"START_REST",set("rest"),...waitFor("rules.restDelayMs"),...unless(A,get("rest"),"SAME_REST"),A,"UNLOCK_SHOCK"
    ],
    navigation:["STEP_MOVEMENT",set("moving"),"SIGNAL_SCAN",
      ...when([get("moving")],[...waitFor("arena.pulseMs"),go("navigation")],["NAV_IDLE"])]
  };
  root.CombatPipelines=programs;
  if(typeof module==="object"&&module.exports)module.exports=programs;
})(globalThis);
