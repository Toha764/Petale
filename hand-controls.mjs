function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

export function updatePinchValues(result, values) {
  let grow = 0;
  let bloom = 0;
  let bloomRotation = 0;
  const hands = result.landmarks ?? [];
  for (let i = 0; i < hands.length; i += 1) {
    const hand = hands[i];
    const palm = distance(hand[0], hand[9]);
    const amount = palm > 0.0001
      ? Math.max(0, Math.min(1, (distance(hand[4], hand[8]) / palm - 0.2) / (1.2 - 0.2)))
      : 0;
    const label = result.handedness?.[i]?.[0]?.categoryName
      ?? result.handedness?.[i]?.[0]?.displayName
      ?? result.handednesses?.[i]?.[0]?.categoryName
      ?? "";
    const side = label.toLowerCase();
    if (side.includes("left")) grow = amount;
    else if (side.includes("right")) {
      bloom = amount;
      bloomRotation = Math.atan2(hand[9].x - hand[0].x, hand[0].y - hand[9].y);
    } else if (hands.length === 1) {
      grow = amount;
    } else if (hands.length === 2) {
      const otherPalm = hands[1 - i][0];
      if (hand[0].x < otherPalm.x) grow = amount;
      else bloom = amount;
    }
  }
  values.grow = grow;
  values.bloom = bloom;
  values.bloomRotation = bloomRotation;
}
