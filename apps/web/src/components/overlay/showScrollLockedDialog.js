const pageLocks = new WeakMap();

function setInlineStyle(element, property, value) {
  const { style } = element;
  const previousValue = style.getPropertyValue(property);
  const previousPriority = style.getPropertyPriority(property);

  style.setProperty(property, value);
  return () => {
    if (previousValue) style.setProperty(property, previousValue, previousPriority);
    else style.removeProperty(property);
  };
}

function lockPageScroll(doc) {
  let lock = pageLocks.get(doc);
  if (!lock) {
    const root = doc.documentElement;
    const restoreStyles = [
      setInlineStyle(root, "overflow-x", "hidden"),
      setInlineStyle(root, "overflow-y", "hidden"),
    ];
    lock = { count: 0, restoreStyles };
    pageLocks.set(doc, lock);
  }

  lock.count += 1;
  return () => {
    lock.count -= 1;
    if (lock.count > 0) return;

    for (const restore of lock.restoreStyles.reverse()) restore();
    pageLocks.delete(doc);
  };
}

export default function showScrollLockedDialog(dialog) {
  const unlockPage = lockPageScroll(dialog.ownerDocument);
  try {
    dialog.showModal();
  } catch (error) {
    unlockPage();
    throw error;
  }

  return () => {
    try {
      if (dialog.open) dialog.close();
    } finally {
      unlockPage();
    }
  };
}
