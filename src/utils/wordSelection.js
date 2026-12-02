function readingTextRoot(node) {
  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  return element?.closest?.('.reading-text') || null;
}

function textOffset(root, node, offset) {
  const range = document.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return range.toString().length;
}

function boundaryOfContainingWord(text, offset, edge, language) {
  let segments;
  try {
    segments = new Intl.Segmenter(language, { granularity: 'word' }).segment(text);
  } catch {
    return offset;
  }

  for (const segment of segments) {
    const end = segment.index + segment.segment.length;
    if (segment.isWordLike && offset > segment.index && offset < end) {
      return edge === 'start' ? segment.index : end;
    }
  }
  return offset;
}

function positionAtTextOffset(root, offset) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let node = walker.nextNode();
  while (node) {
    if (remaining <= node.textContent.length) return { node, offset: remaining };
    remaining -= node.textContent.length;
    node = walker.nextNode();
  }
  return { node: root, offset: root.childNodes.length };
}

export function expandSelectionToWordBoundaries(selection, language) {
  const range = selection.getRangeAt(0);
  const startRoot = readingTextRoot(range.startContainer);
  const endRoot = readingTextRoot(range.endContainer);
  if (!startRoot || !endRoot) return range;

  const startOffset = textOffset(startRoot, range.startContainer, range.startOffset);
  const endOffset = textOffset(endRoot, range.endContainer, range.endOffset);
  const expandedStart = boundaryOfContainingWord(startRoot.textContent, startOffset, 'start', language);
  const expandedEnd = boundaryOfContainingWord(endRoot.textContent, endOffset, 'end', language);
  if (expandedStart === startOffset && expandedEnd === endOffset) return range;

  const expandedRange = range.cloneRange();
  if (expandedStart !== startOffset) {
    const start = positionAtTextOffset(startRoot, expandedStart);
    expandedRange.setStart(start.node, start.offset);
  }
  if (expandedEnd !== endOffset) {
    const end = positionAtTextOffset(endRoot, expandedEnd);
    expandedRange.setEnd(end.node, end.offset);
  }
  selection.removeAllRanges();
  selection.addRange(expandedRange);
  return selection.getRangeAt(0);
}
