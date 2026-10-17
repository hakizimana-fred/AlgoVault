import type { Def } from './define.ts';
import { ARRAYS } from './arrays.ts';
import { POINTERS } from './pointers.ts';
import { SLIDING } from './sliding.ts';
import { STACKS } from './stacks.ts';
import { BSEARCH } from './bsearch.ts';
import { LISTS } from './lists.ts';
import { TREES } from './trees.ts';
import { HEAPS } from './heaps.ts';
import { BACKTRACK } from './backtrack.ts';
import { TRIES } from './tries.ts';
import { GRAPHS } from './graphs.ts';
import { INTERVALS } from './intervals.ts';
import { BITS } from './bits.ts';
import { DP } from './dp.ts';
import { ADVANCED } from './advanced.ts';

export const ALL_DEFS: Def[] = [...ARRAYS, ...POINTERS, ...SLIDING, ...STACKS, ...BSEARCH, ...LISTS, ...TREES, ...HEAPS, ...BACKTRACK, ...TRIES, ...GRAPHS, ...INTERVALS, ...BITS, ...DP, ...ADVANCED];
