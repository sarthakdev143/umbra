/**
 * The night report.
 *
 * The report is the last thing anybody reads, and it is read by people who
 * want to know what they are owed. Every label on it is here.
 */

export const RESULTS = {
  /** The heading of the report, before the game has named it. */
  'results.title.default': 'Investigation ended',
  /** The small line above the heading. */
  'results.eyebrow.default': 'Night report',
  /**
   * The word in a report title that means the contract was paid.
   *
   * The game hands the report over as a title and a body, and the
   * title is the only thing that says whether it was paid.
   */
  'results.eyebrow.paidWhen': 'complete',
  /** The small line above the heading, when the contract was paid. */
  'results.eyebrow.paid': 'Night report \u2014 the contract was paid',

  /** The heading above the list of what the contract paid. */
  'results.payout.title': 'What the contract paid',
  /** The heading above the list of what the team found. */
  'results.evidence.title': 'What the team found',
  /** The line under an empty list of readings. */
  'results.evidence.empty': 'Nothing was recorded.',
  /** Who filed a reading, beside its name on the report. */
  'results.evidence.finder': ' \u2014 {who}',
  /** The label above the reveal of the ghost of the night. */
  'results.note.label': 'What it was',
  /** The ghost's body, in one line built from its silhouette. */
  'results.reveal.silhouette': '{height} m tall, {eyes}.',
  /** How the eyes sat in the hollow, by the shape the ghost wears. */
  'results.reveal.eyes.pits': 'two round pits for eyes',
  /** Eyes cut as horizontal slits. */
  'results.reveal.eyes.slits': 'two narrow slits for eyes',
  /** Eyes cut as vertical needles. */
  'results.reveal.eyes.needles': 'two vertical needles for eyes',
  /** A single eye in the hollow. */
  'results.reveal.eyes.single': 'a single eye',
  /** Eyes as hollow rings. */
  'results.reveal.eyes.rings': 'two hollow rings for eyes',
  /** Three eyes stacked in the hollow. */
  'results.reveal.eyes.trio': 'three eyes stacked in the dark',
  /** The line under the body that says how it carried itself. */
  'results.reveal.trait': 'Seen whole: {traits}.',
  /** The tallest frame in the roster. */
  'results.reveal.clause.tallest': 'the tallest frame in the roster',
  /** The shortest frame in the roster. */
  'results.reveal.clause.shortest': 'the shortest frame in the roster',
  /** Long horns growing from the cowl. */
  'results.reveal.clause.hornsLong': 'long horns curving off the cowl',
  /** Short horns growing from the cowl. */
  'results.reveal.clause.hornsShort': 'short horns on the cowl',
  /** A long veil behind the shoulders. */
  'results.reveal.clause.veilLong': 'a long veil trailing behind it',
  /** A veil flaring wide at the hem. */
  'results.reveal.clause.veilWide': 'a veil flaring wide behind its shoulders',
  /** A veil behind the shoulders. */
  'results.reveal.clause.veil': 'a veil trailing behind its shoulders',
  /** A second cowl beside the first. */
  'results.reveal.clause.twin': 'a second cowl growing beside the first',
  /** No arms at all under the robe. */
  'results.reveal.clause.armless': 'no arms at all',
  /** Hands hanging from the sleeves. */
  'results.reveal.clause.hands': 'hands hanging from the sleeves',
  /** A heavy shoulder mantle. */
  'results.reveal.clause.collarHeavy': 'a heavy shoulder mantle',
  /** A shoulder mantle. */
  'results.reveal.clause.collar': 'a shoulder mantle',
  /** A deep hunch. */
  'results.reveal.clause.hunchDeep': 'a deep hunch',
  /** A slight hunch. */
  'results.reveal.clause.hunch': 'a slight hunch',
  /** A lean to the left. */
  'results.reveal.clause.leanLeft': 'a lean to the left',
  /** A lean to the right. */
  'results.reveal.clause.leanRight': 'a lean to the right',
  /** A thin shoulder mantle. */
  'results.reveal.clause.collarLight': 'a thin shoulder mantle',
  /** A hem flaring wide across the floor. */
  'results.reveal.clause.hemWide': 'a hem flaring wide across the floor',
  /** A hem narrow enough to trail under the robe. */
  'results.reveal.clause.hemNarrow': 'a narrow hem trailing under it',
  /** A hem that dissolves into the air before reaching the floor. */
  'results.reveal.clause.hemDissolving':
    'a robe that dissolves before it reaches the floor',
  /** A cowl sunk into the shoulders. */
  'results.reveal.clause.cowlLow': 'a cowl sunk low into the shoulders',
  /** A cowl stretched high above the shoulders. */
  'results.reveal.clause.cowlHigh': 'a cowl drawn up high above the shoulders',
  /** A wide cowl around the hollow. */
  'results.reveal.clause.cowlWide': 'a wide cowl over the hollow',
  /** A narrow cowl around the hollow. */
  'results.reveal.clause.cowlNarrow': 'a narrow cowl over the hollow',
  /** Shoulders that spread wider than the robe. */
  'results.reveal.clause.shouldersWide': 'shoulders that spread wider than the robe',
  /** A heavy, broad build. */
  'results.reveal.clause.heavy': 'a heavy, broad build',
  /** A thin frame. */
  'results.reveal.clause.thin': 'a thin frame',
  /** A ghost whose silhouette carries no mark of its own. */
  'results.reveal.clause.plain': 'nothing but the hood and the dark',

  /** The heading above the night's own numbers. */
  'results.summary.label': 'The night',
  /** How long the night took, in the summary of the report. */
  'results.summary.time': 'The night took {time}.',
  /** How many distinct kinds of reading the team filed. */
  'results.summary.readings': 'Distinct evidence recorded: {count}',
  /** The objective line when the team got it done. */
  'results.summary.objectiveDone': 'Objective: {objective} \u2014 done',
  /** The objective line when the team walked away from it. */
  'results.summary.objectiveAbandoned': 'Objective: {objective} \u2014 abandoned',
  /** The objective line when the team did not finish it. */
  'results.summary.objectiveFailed': 'Objective: {objective} \u2014 not finished',
  /** The investigators who came back out of the building. */
  'results.summary.survived': 'Made it out: {names}',
  /** The investigators who did not come back out. */
  'results.summary.lost': 'Lost: {names}',

  /** The button that goes back to the truck. */
  'results.action.backToTruck': 'Return to the truck',
  /** The button that leaves the room for good. */
  'results.action.leave': 'Leave',

  /** The heading of a night whose contract was paid. */
  'results.title.win': 'Contract complete',
  /** The heading of a night the team walked out of. */
  'results.title.abort': 'Contract abandoned',
  /** The heading of a night the team did not survive. */
  'results.title.loss': 'Contract failed',
  /** The small line above the heading of a night that was won. */
  'results.eyebrow.win': 'The night is over',
  /** The small line above the heading of a night that was lost or abandoned. */
  'results.eyebrow.loss': 'The night ended',

  /** The verdict of a night that was won. */
  'results.verdict.win': 'You got out alive.',
  /** The verdict of a night the team walked out of. */
  'results.verdict.abort': 'You left the building.',
  /** The verdict of a night the team did not survive. */
  'results.verdict.loss': 'The team did not make it out.',

  /** Why the night ended, when the team walked out on the contract. */
  'results.reason.abandoned': 'You left the contract',
  /** Why the night ended, when the outcome did not carry a reason. */
  'results.reason.over': 'The contract is over',
  /** Why the night ended, when the ghost destroyed the objective. */
  'results.reason.objectiveLost': 'The ghost destroyed the objective',
  /** Why the night ended, when permadeath caught the last investigator. */
  'results.reason.caughtLast': 'The ghost caught the last investigator',
  /** Why the night ended, when the team carried the objective out to the van. */
  'results.reason.carried': 'You got the objective out of the building',
  /** Why the night ended, when the team photographed the ghost. */
  'results.reason.photographed': 'You photographed the ghost',
  /** Why the night ended, when the team drove the ghost out with a smudge. */
  'results.reason.smudged': 'You drove the ghost out with a smudge',
  /** Why the night ended, when the team got out of the building. */
  'results.reason.escaped': 'You got out of the building',
  /** Why the night ended, when the team named the ghost on the board. */
  'results.reason.identified': 'You identified {name}',
  /** Why the night ended, when the ghost that was named has no known name. */
  'results.reason.identifiedUnknown': 'You identified the ghost',

  /** The heading above the team's ghost votes in the report. */
  'results.debrief.title': 'The team\u2019s vote',
  /** One investigator's vote in the report. */
  'results.debrief.vote': '{who} voted {ghost}',
  /** The team's pick matched the ghost in the building. */
  'results.debrief.matched': 'Team pick: {pick} \u2014 right, it was {truth}.',
  /** The team's pick was not the ghost in the building. */
  'results.debrief.missed': 'Team pick: {pick} \u2014 wrong, it was {truth}.',
  /** Nobody voted during the night. */
  'results.debrief.noVotes': 'Nobody voted. It was {truth}.',

  /** The label over the ghost of the night on the report. */
  'results.fact.ghost': 'Ghost',
  /** The label over the objective of the night on the report. */
  'results.fact.objective': 'Objective',
  /** The label over the difficulty of the night on the report. */
  'results.fact.difficulty': 'Difficulty',
  /** The label over how long the night took on the report. */
  'results.fact.time': 'Time',
  /** How long the night took, in the fact grid of the report. */
  'results.fact.timeValue': '{minutes}m {seconds}s',
  /** The label over how many investigators were left on the report. */
  'results.fact.survivors': 'Survivors',
  /** How many of the team were left, in the fact grid of the report. */
  'results.fact.survivorsValue': '{survivors} of {team}',
  /** The label over what the investigator's wallet holds on the report. */
  'results.fact.wallet': 'Wallet',
  /** A sum of money, in the fact grid of the report. */
  'results.fact.moneyValue': '${amount}',
  /** A sum of money the night took away, written as a deduction. */
  'results.fact.moneyNegative': '-${amount}',
  /** The label over what the contract paid, when it paid nothing. */
  'results.fact.payout': 'Payout',
  /** The ghost of the night, when the report does not know its name. */
  'results.fact.unknownGhost': 'Unknown',
  /** The name of a reading's finder, when the report does not know it. */
  'results.fact.team': 'the team',

  /** The label over the part of the payout every contract starts with. */
  'results.payout.baseAward': 'Base award',
  /** The label over the part of the payout the night's difficulty sets. */
  'results.payout.difficultyAward': 'Difficulty award',
  /** The label over the part of the payout the contract's objectives set. */
  'results.payout.objectiveAward': 'Objective award',
  /** The label over the part of the payout for coming back alive. */
  'results.payout.survivorAward': 'Survival bonus',
  /** The label over the part of the payout the ghost's rating sets. */
  'results.payout.ghostRating': 'Ghost rating',
  /** The label over a surviving investigator's whole award (the breakdown sum). */
  'results.payout.total': 'A survivor’s total',
  /** The label over what this investigator was actually paid. */
  'results.payout.yourShare': 'You were paid',
  /** The wallet before the night paid and after it, under the payout. */
  'results.payout.walletChange': 'Wallet: {before} \u2192 {after}',
  /** What a night that paid nothing says it paid. */
  'results.payout.nothing': 'Nothing',
} as const;
