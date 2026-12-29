/**
 * The words the tools use.
 *
 * The readings a tool reports and the read-out it shows while it is in hand.
 * The belt names tools in full (via the catalogue), so there are no short
 * names left to keep in sync.
 */

export const TOOLS = {
  /* ---------------------------------------------------------- the readings */
  /** An EMF reader that has not picked up a field. */
  'tools.emf.reading.none': 'Rudraksha Spandan: no reading',
  /** An EMF reader reading below level five. */
  'tools.emf.reading.level': 'Rudraksha Spandan: Level {level}',
  /** An EMF reader at level five. */
  'tools.emf.reading.level5': 'Rudraksha Spandan reached Level 5',
  /** The name of the EMF reader in the read-out. */
  'tools.emf.readout.label': 'Rudraksha Spandan',
  /** The EMF reader's read-out value. */
  'tools.emf.readout.value': 'Level {level}',

  /** An Akashvani that answered. */
  'tools.spiritbox.reading.answered': 'The Akashvani answered',
  /** An Akashvani that heard nothing. */
  'tools.spiritbox.reading.silent': 'The Akashvani stayed silent',
  /** The name of the Akashvani in the read-out. */
  'tools.spiritbox.readout.label': 'Akashvani',
  /** The Akashvani's read-out while it has an answer. */
  'tools.spiritbox.readout.response': 'Response',
  /** The Akashvani's read-out while it has only noise. */
  'tools.spiritbox.readout.static': 'Static',

  /** A Sheet Lahar below freezing. */
  'tools.thermometer.reading.freezing': 'The temperature dropped to {temp}°C',
  /** A Sheet Lahar above freezing. */
  'tools.thermometer.reading.temperature': 'Temperature {temp}°C',
  /** The name of the Sheet Lahar in the read-out. */
  'tools.thermometer.readout.label': 'Sheet Lahar',
  /** The Sheet Lahar's read-out value. */
  'tools.thermometer.readout.value': '{temp}°C',

  /** The Kumkum Ash showing the ghost itself. */
  'tools.uv.reading.lit': 'The ghost is lit up by the Kumkum Ash',
  /** The Kumkum Ash showing fingerprints. */
  'tools.uv.reading.fingerprints': 'Fingerprints under the Kumkum Ash',
  /** The Kumkum Ash showing footprints. */
  'tools.uv.reading.footprints': 'Footprints under the Kumkum Ash',
  /** The Kumkum Ash showing nothing. */
  'tools.uv.reading.none': 'No fingerprints under the Kumkum Ash',
  /** The name of the Kumkum Ash in the read-out. */
  'tools.uv.readout.label': 'Kumkum Ash',
  /** The Kumkum Ash's read-out value. */
  'tools.uv.readout.value': 'Ready · {range} m',

  /** The projector showing a silhouette. */
  'tools.dots.reading.silhouette': 'A silhouette crossed the projector beams',
  /** The projector showing nothing. */
  'tools.dots.reading.nothing': 'Nothing on the Darpan Chhaya',
  /** The name of the projector in the read-out. */
  'tools.dots.readout.label': 'Darpan Chhaya',
  /** The projector's read-out value. */
  'tools.dots.readout.value': 'Ready · {range} m',

  /** A camera that cannot see the ghost. */
  'tools.camera.reading.nothingInFrame': 'Nothing in frame',
  /** A camera showing a ghost orb. */
  'tools.camera.reading.orb': 'A ghost orb on the camera feed',
  /** The name of the camera in the read-out. */
  'tools.camera.readout.label': 'Camera',
  /** The camera's read-out value. */
  'tools.camera.readout.value': 'Ready · {charge}%',

  /** A crucifix with none left to raise. */
  'tools.crucifix.reading.none': 'No crucifix left',
  /** The name of the crucifix in the read-out. */
  'tools.crucifix.readout.label': 'Crucifix',
  /** A raised crucifix's read-out value. */
  'tools.crucifix.readout.active': 'Active · {range} m',
  /** A crucifix waiting to be raised. */
  'tools.crucifix.readout.ready': 'Ready',

  /** A smudge stick with none left. */
  'tools.smudge.reading.none': 'No smudge sticks left',
  /** The ghost walking into a burning smudge. */
  'tools.smudge.reading.blinded': 'The ghost was blinded by the incense',
  /** The name of the smudge in the read-out. */
  'tools.smudge.readout.label': 'Smudge',
  /** The smudge's read-out value. */
  'tools.smudge.readout.value': 'Ready · {seconds} s',

  /** A tier that forbids medicine. */
  'tools.pills.reading.noMedication': 'The medication does nothing on this tier',
  /** A pill that steadied the investigator. */
  'tools.pills.reading.steadier': 'You feel steadier (+{amount} sanity)',
  /** A pill that could not restore the investigator. */
  'tools.pills.reading.restores': 'The medication restores {amount} sanity',
  /** The name of the medicine in the read-out. */
  'tools.pills.readout.label': 'Medication',
  /** The medicine's read-out value. */
  'tools.pills.readout.value': 'Ready · +{restore}%',

  /** A salt pile with none left. */
  'tools.salt.reading.none': 'No salt left',
  /** The ghost walking over a salt pile. */
  'tools.salt.reading.disturbed': 'The salt was disturbed',
  /** The name of the salt in the read-out. */
  'tools.salt.readout.label': 'Salt',
  /** The salt's read-out value. */
  'tools.salt.readout.value': 'Ready · {amount} kg',

  /** The ghost writing in the book. */
  'tools.book.reading.wrote': 'The ghost wrote on the wall',
  /** A book with nothing new. */
  'tools.book.reading.nothing': 'The book shows nothing new',
  /** The name of the book in the read-out. */
  'tools.book.readout.label': 'Ghost Book',
  /** The book's read-out value. */
  'tools.book.readout.value': 'Ready · +{rate}%',

  /** A candle with none left. */
  'tools.candle.reading.none': 'No candles left',
  /** The ghost putting out a flame. */
  'tools.candle.reading.flameOut': 'The ghost put out a flame',
  /** The name of the candle in the read-out. */
  'tools.candle.readout.label': 'Firelight',
  /** The candle's read-out value. */
  'tools.candle.readout.value': 'Ready · {seconds} s',

  /** The name of the flashlight in the read-out. */
  'tools.flashlight.readout.label': 'Flashlight',
  /** The flashlight's read-out value. */
  'tools.flashlight.readout.value': 'In hand · {seconds} s',
} as const;
