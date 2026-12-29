import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bodyMassData,
  composeTransforms,
  fixtureDensities,
  invertTransform,
  pointInShape,
  polygonCentroid,
  polygonProblems,
  shapeBounds,
  shapeFrame,
  shapeGeometryValid,
  shapeMass,
  transformPoint,
} from '../lib/geometry.js';

const EPSILON = 1e-9;

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) < EPSILON, `${message ?? ''} expected ${expected}, got ${actual}`);
}

function nearBox(actual, expected) {
  for (const key of ['minX', 'minY', 'maxX', 'maxY']) near(actual[key], expected[key], key);
}

const IDENTITY = { x: 0, y: 0, angle: 0 };

test('transformPoint rotates counter-clockwise then translates', () => {
  const p = transformPoint({ x: 1, y: 2, angle: Math.PI / 2 }, { x: 1, y: 0 });
  near(p.x, 1);
  near(p.y, 3);
});

test('composeTransforms equals applying the child then the parent', () => {
  const parent = { x: 2, y: -1, angle: 0.7 };
  const child = { x: -0.5, y: 1.5, angle: -1.2 };
  const composed = composeTransforms(parent, child);
  near(composed.angle, -0.5);
  const point = { x: 0.3, y: -0.8 };
  const direct = transformPoint(composed, point);
  const stepwise = transformPoint(parent, transformPoint(child, point));
  near(direct.x, stepwise.x);
  near(direct.y, stepwise.y);
});

test('shapeBounds of a circle is its center ± radius under the transform', () => {
  const box = shapeBounds({ type: 'circle', center: [1, 0], radius: 0.25 }, { x: 0, y: 0, angle: Math.PI / 2 });
  nearBox(box, { minX: -0.25, minY: 0.75, maxX: 0.25, maxY: 1.25 });
});

test('shapeBounds of a rotated box covers its corners', () => {
  const box = shapeBounds({ type: 'box', center: [0, 0], width: 2, height: 2, angle: Math.PI / 4 }, IDENTITY);
  nearBox(box, { minX: -Math.SQRT2, minY: -Math.SQRT2, maxX: Math.SQRT2, maxY: Math.SQRT2 });
  const moved = shapeBounds({ type: 'box', center: [1, 0], width: 2, height: 1, angle: 0 }, { x: 0, y: 3, angle: 0 });
  nearBox(moved, { minX: 0, minY: 2.5, maxX: 2, maxY: 3.5 });
});

test('shapeBounds of a polygon covers its vertices', () => {
  const box = shapeBounds({ type: 'polygon', vertices: [[0, 0], [2, 0], [1, 1]] }, { x: 1, y: 1, angle: 0 });
  nearBox(box, { minX: 1, minY: 1, maxX: 3, maxY: 2 });
});

test('shapeBounds throws on unknown types and empty polygons', () => {
  assert.throws(() => shapeBounds({ type: 'capsule' }, IDENTITY), TypeError);
  assert.throws(() => shapeBounds({ type: 'polygon', vertices: [] }, IDENTITY), TypeError);
});

test('invertTransform undoes a transform', () => {
  const t = { x: 2, y: -3, angle: 0.9 };
  const inverse = invertTransform(t);
  near(inverse.angle, -0.9);
  const point = { x: 0.4, y: 1.7 };
  const back = transformPoint(inverse, transformPoint(t, point));
  near(back.x, point.x);
  near(back.y, point.y);
  const identity = composeTransforms(t, inverse);
  near(identity.x, 0);
  near(identity.y, 0);
  near(identity.angle, 0);
  assert.ok(Object.is(invertTransform(IDENTITY).x, 0));
});

test('pointInShape tests circles under the body transform with a tolerance', () => {
  const circle = { type: 'circle', center: [1, 0], radius: 0.5 };
  const body = { x: 0, y: 2, angle: Math.PI / 2 };
  assert.equal(pointInShape(circle, body, { x: 0, y: 3 }), true);
  assert.equal(pointInShape(circle, body, { x: 0, y: 3.6 }), false);
  assert.equal(pointInShape(circle, body, { x: 0, y: 3.6 }, 0.11), true);
  assert.equal(pointInShape(circle, body, { x: 1, y: 2 }), false);
});

test('pointInShape tests rotated boxes, with the tolerance measured from the edges', () => {
  const box = { type: 'box', center: [0, 0], width: 2, height: 1, angle: Math.PI / 2 };
  assert.equal(pointInShape(box, IDENTITY, { x: 0, y: 0.9 }), true);
  assert.equal(pointInShape(box, IDENTITY, { x: 0.9, y: 0 }), false);
  assert.equal(pointInShape(box, IDENTITY, { x: 0.55, y: 0 }, 0.1), true);
  assert.equal(pointInShape(box, IDENTITY, { x: 0.55, y: 1.05 }, 0.06), false);
  assert.equal(pointInShape(box, IDENTITY, { x: 0.53, y: 1.03 }, 0.06), true);
  assert.equal(pointInShape(box, { x: 5, y: 0, angle: 0 }, { x: 5.9, y: 0 }), false);
  assert.equal(pointInShape(box, { x: 5, y: 0, angle: Math.PI / 2 }, { x: 5.9, y: 0 }), true);
});

test('pointInShape tests polygons, concave drafts included', () => {
  const triangle = { type: 'polygon', vertices: [[0, 0], [2, 0], [0, 2]] };
  assert.equal(pointInShape(triangle, IDENTITY, { x: 0.5, y: 0.5 }), true);
  assert.equal(pointInShape(triangle, IDENTITY, { x: 1.2, y: 1.2 }), false);
  assert.equal(pointInShape(triangle, IDENTITY, { x: 1.2, y: 1.2 }, 0.3), true);
  assert.equal(pointInShape(triangle, { x: 10, y: 0, angle: 0 }, { x: 10.5, y: 0.5 }), true);
  const notch = { type: 'polygon', vertices: [[0, 0], [4, 0], [4, 4], [2, 1], [0, 4]] };
  assert.equal(pointInShape(notch, IDENTITY, { x: 2, y: 3 }), false);
  assert.equal(pointInShape(notch, IDENTITY, { x: 1, y: 1.5 }), true);
});

test('pointInShape returns false for invalid geometry and never throws', () => {
  const p = { x: 0, y: 0 };
  for (const shape of [
    null,
    undefined,
    {},
    { type: 'capsule' },
    { type: 'circle', center: [0, 0], radius: 0 },
    { type: 'circle', center: [0, 0], radius: -1 },
    { type: 'circle', center: [0, Number.NaN], radius: 1 },
    { type: 'box', center: [0, 0], width: 0, height: 1, angle: 0 },
    { type: 'box', center: [0, 0], width: 1, height: -1, angle: 0 },
    { type: 'box', center: [0, 0], width: 1, height: 1 },
    { type: 'polygon', vertices: [[-1, -1], [1, -1]] },
    { type: 'polygon', vertices: [[-1, -1], [1, -1], [0, 'x']] },
    { type: 'polygon' },
  ]) {
    assert.equal(pointInShape(shape, IDENTITY, p, 10), false, JSON.stringify(shape));
  }
  const circle = { type: 'circle', center: [0, 0], radius: 1 };
  assert.equal(pointInShape(circle, { x: Number.NaN, y: 0, angle: 0 }, p), false);
  assert.equal(pointInShape(circle, IDENTITY, { x: Number.POSITIVE_INFINITY, y: 0 }), false);
  assert.equal(pointInShape(circle, IDENTITY, p, Number.NaN), true);
});

const INVALID_SHAPES = [
  null,
  undefined,
  {},
  'circle',
  { type: 'capsule' },
  { type: 'circle', center: [0, 0], radius: 0 },
  { type: 'circle', center: [0, 0], radius: -1 },
  { type: 'circle', center: [0, Number.NaN], radius: 1 },
  { type: 'circle', center: [0, 0], radius: Number.POSITIVE_INFINITY },
  { type: 'box', center: [0, 0], width: 0, height: 1, angle: 0 },
  { type: 'box', center: [0, 0], width: 1, height: -1, angle: 0 },
  { type: 'box', center: [0, 0], width: 1, height: 1 },
  { type: 'box', center: [0, 0], width: 1, height: 1, angle: Number.NaN },
  { type: 'polygon', vertices: [[-1, -1], [1, -1]] },
  { type: 'polygon', vertices: [[-1, -1], [1, -1], [0, 'x']] },
  { type: 'polygon', vertices: [] },
  { type: 'polygon' },
];

const VALID_SHAPES = [
  { type: 'circle', center: [0, 0], radius: 1 },
  { type: 'box', center: [1, 0], width: 2, height: 1, angle: 0.3 },
  { type: 'polygon', vertices: [[0, 0], [2, 0], [0, 2]] },
  { type: 'polygon', vertices: [[0, 0], [4, 0], [4, 4], [2, 1], [0, 4]] },
  { type: 'polygon', vertices: [[0, 0], [1, 1], [1, 0], [0, 1]] },
];

test('shapeGeometryValid rejects invalid geometry and accepts convex and concave shapes', () => {
  for (const shape of INVALID_SHAPES) assert.equal(shapeGeometryValid(shape), false, JSON.stringify(shape));
  for (const shape of VALID_SHAPES) assert.equal(shapeGeometryValid(shape), true, JSON.stringify(shape));
});

test('pointInShape rejects exactly the shapes shapeGeometryValid rejects', () => {
  for (const shape of INVALID_SHAPES) assert.equal(pointInShape(shape, IDENTITY, { x: 0, y: 0 }, 100), false, JSON.stringify(shape));
  for (const shape of VALID_SHAPES) assert.equal(pointInShape(shape, IDENTITY, { x: 0, y: 0 }, 100), true, JSON.stringify(shape));
});

test('shapeMass is area × density at the shape center or centroid', () => {
  const circle = shapeMass({ type: 'circle', center: [1, 2], radius: 0.5 }, 2);
  near(circle.mass, Math.PI * 0.5);
  assert.deepEqual(circle.center, { x: 1, y: 2 });
  const box = shapeMass({ type: 'box', center: [-1, 0], width: 2, height: 3, angle: 0.4 }, 0.5);
  near(box.mass, 3);
  assert.deepEqual(box.center, { x: -1, y: 0 });
  const triangle = shapeMass({ type: 'polygon', vertices: [[0, 0], [3, 0], [0, 3]] }, 1);
  near(triangle.mass, 4.5);
  near(triangle.center.x, 1);
  near(triangle.center.y, 1);
  const clockwise = shapeMass({ type: 'polygon', vertices: [[0, 3], [3, 0], [0, 0]] }, 1);
  near(clockwise.mass, 4.5);
  near(clockwise.center.x, 1);
  near(clockwise.center.y, 1);
});

test('shapeMass gives no mass for invalid geometry or density', () => {
  const none = { mass: 0, center: null };
  assert.deepEqual(shapeMass({ type: 'circle', center: [0, 0], radius: 0 }, 1), none);
  assert.deepEqual(shapeMass({ type: 'polygon', vertices: [[0, 0], [1, 1], [2, 2]] }, 1), none);
  assert.deepEqual(shapeMass({ type: 'capsule' }, 1), none);
  assert.deepEqual(shapeMass({ type: 'circle', center: [0, 0], radius: 1 }, -1), none);
  assert.deepEqual(shapeMass({ type: 'circle', center: [0, 0], radius: 1 }, Number.NaN), none);
  assert.equal(shapeMass({ type: 'circle', center: [0, 0], radius: 1 }, 0).mass, 0);
});

test('bodyMassData matches the DESIGN §3.3 example: 3 kg over a 1 × 0.5 and a 0.5 × 0.5 box', () => {
  const body = {
    mass: 3,
    fixtures: [
      { shape: { type: 'box', center: [0, 0], width: 1, height: 0.5, angle: 0 } },
      { shape: { type: 'box', center: [1, 0], width: 0.5, height: 0.5, angle: 0 } },
    ],
  };
  const data = bodyMassData(body);
  near(data.mass, 3);
  near(data.center.x, 1 / 3);
  near(data.center.y, 0);
  near(data.inertia, 2 * 1.25 / 12 + 2 / 9 + 0.5 / 12 + 4 / 9);
  assert.deepEqual(fixtureDensities(body), [4, 4]);
});

test('sensors carry no mass unless the body has only sensors; invalid shapes get density 0', () => {
  const solid = { shape: { type: 'box', center: [0, 0], width: 1, height: 1, angle: 0 }, isSensor: false };
  const sensor = { shape: { type: 'box', center: [3, 0], width: 2, height: 2, angle: 0 }, isSensor: true };
  const broken = { shape: { type: 'circle', center: [9, 9], radius: 0 } };
  const mixed = { mass: 2, fixtures: [solid, sensor, broken] };
  assert.deepEqual(fixtureDensities(mixed), [2, 0, 0]);
  assert.deepEqual(bodyMassData(mixed), { mass: 2, center: { x: 0, y: 0 }, inertia: 2 / 6 });
  const sensors = { mass: 1, fixtures: [sensor, { ...sensor, shape: { ...sensor.shape, center: [5, 0] } }] };
  assert.deepEqual(fixtureDensities(sensors), [0.125, 0.125]);
  const data = bodyMassData(sensors);
  near(data.mass, 1);
  near(data.center.x, 4);
  near(data.inertia, 2 * 0.125 * (4 * 8 / 12) + 1);
});

test('changing body.mass scales the inertia and keeps the center', () => {
  const fixtures = [{ shape: { type: 'circle', center: [1, 0], radius: 0.5 } }, { shape: { type: 'box', center: [0, 0], width: 1, height: 1, angle: 0 } }];
  const one = bodyMassData({ mass: 1, fixtures });
  const five = bodyMassData({ mass: 5, fixtures });
  near(five.center.x, one.center.x);
  near(five.inertia, 5 * one.inertia);
});

test('polygonProblems: a valid convex counter-clockwise polygon gives null', () => {
  assert.equal(polygonProblems([[0, 0], [1, 0], [1, 1], [0, 1]]), null);
  assert.equal(polygonProblems([[0, 0], [1, 0], [0, 1]]), null);
});

test('polygonProblems: fewer than 3 or more than 8 vertices, or bad items, give count', () => {
  assert.equal(polygonProblems([[0, 0], [1, 0]]), 'count');
  assert.equal(polygonProblems([]), 'count');
  assert.equal(polygonProblems('x'), 'count');
  assert.equal(polygonProblems(null), 'count');
  assert.equal(polygonProblems([[0, 0], [1, 0], [NaN, 1]]), 'count');
  assert.equal(polygonProblems([[0, 0], [1, 0], 5]), 'count');
  const nine = Array.from({ length: 9 }, (_, i) => [Math.cos((i * 2 * Math.PI) / 9), Math.sin((i * 2 * Math.PI) / 9)]);
  assert.equal(polygonProblems(nine), 'count');
  assert.equal(polygonProblems(nine.slice(0, 8)), null);
});

test('polygonProblems: clockwise gives notCcw', () => {
  assert.equal(polygonProblems([[0, 0], [0, 1], [1, 1], [1, 0]]), 'notCcw');
});

test('polygonProblems: a reflex vertex gives notConvex', () => {
  assert.equal(polygonProblems([[0, 0], [2, 0], [1, 0.5], [2, 2], [0, 2]]), 'notConvex');
});

test('polygonProblems: collinear consecutive vertices give degenerate', () => {
  assert.equal(polygonProblems([[0, 0], [1, 0], [2, 0], [2, 1], [0, 1]]), 'degenerate');
  assert.equal(polygonProblems([[0, 0], [1, 1], [2, 2]]), 'degenerate');
});

test('polygonProblems: vertices closer than 0.0025 m give degenerate', () => {
  assert.equal(polygonProblems([[0, 0], [0.002, 0], [1, 1], [0, 1]]), 'degenerate');
  assert.equal(polygonProblems([[0, 0], [1, 0], [1, 1], [1, 1], [0, 1]]), 'degenerate');
  assert.equal(polygonProblems([[0, 0], [0.003, 0], [0.003, 1], [0, 1]]), null);
});

test('polygonProblems: a five-point star gives notConvex', () => {
  const star = [0, 2, 4, 1, 3].map((i) => [Math.cos((i * 2 * Math.PI) / 5), Math.sin((i * 2 * Math.PI) / 5)]);
  assert.equal(polygonProblems(star), 'notConvex');
});

test('polygonProblems: checks run in the documented order', () => {
  assert.equal(polygonProblems([[0, 0], [0, 0], [0, 1], [1, 1], [1, 0]]), 'degenerate');
  assert.equal(polygonProblems([[0, 0], [0, 1], [1, 1]]), 'notCcw');
});
test('polygonCentroid of a square is its center', () => {
  const c = polygonCentroid([[1, 1], [3, 1], [3, 3], [1, 3]]);
  near(c.x, 2);
  near(c.y, 2);
});

test('polygonCentroid of a triangle is the vertex average', () => {
  const c = polygonCentroid([[0, 0], [3, 0], [0, 3]]);
  near(c.x, 1);
  near(c.y, 1);
});

test('polygonCentroid weights by area, not by vertex count', () => {
  const c = polygonCentroid([[0, 0], [2, 0], [2, 1], [1, 1], [0, 1]]);
  near(c.x, 1);
  near(c.y, 0.5);
});

test('polygonCentroid accepts clockwise input', () => {
  const c = polygonCentroid([[0, 3], [3, 0], [0, 0]]);
  near(c.x, 1);
  near(c.y, 1);
});

test('polygonCentroid of a zero-area polygon is the vertex average', () => {
  const c = polygonCentroid([[0, 0], [1, 1], [2, 2]]);
  near(c.x, 1);
  near(c.y, 1);
});

test('polygonCentroid never yields -0', () => {
  const c = polygonCentroid([[-1, -1], [1, -1], [1, 1], [-1, 1]]);
  assert.ok(Object.is(c.x, 0) && Object.is(c.y, 0), `${c.x}, ${c.y}`);
  const flat = polygonCentroid([[-1, 0], [0, 0], [1, 0]]);
  assert.ok(Object.is(flat.x, 0) && Object.is(flat.y, 0));
});

test('bodyMassData adds the inertia about the center of mass, as Box2D computes it', () => {
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);
  const circle = bodyMassData({ mass: 2 * Math.PI, fixtures: [{ shape: { type: 'circle', center: [1, 2], radius: 1 } }] });
  close(circle.mass, 2 * Math.PI);
  assert.deepEqual(circle.center, { x: 1, y: 2 });
  close(circle.inertia, Math.PI);
  const box = bodyMassData({ mass: 2, fixtures: [{ shape: { type: 'box', center: [1, 0], width: 2, height: 1, angle: 0.7 } }] });
  close(box.mass, 2);
  close(box.inertia, 5 / 6);
  const square = [[0, -0.5], [2, -0.5], [2, 0.5], [0, 0.5]];
  const polygon = bodyMassData({ mass: 2, fixtures: [{ shape: { type: 'polygon', vertices: square } }] });
  close(polygon.mass, 2);
  close(polygon.center.x, 1);
  close(polygon.inertia, 5 / 6);
  const clockwise = bodyMassData({ mass: 2, fixtures: [{ shape: { type: 'polygon', vertices: [...square].reverse() } }] });
  close(clockwise.inertia, 5 / 6);
  const pair = bodyMassData({
    mass: 2 * Math.PI,
    fixtures: [{ shape: { type: 'circle', center: [-1, 0], radius: 1 } }, { shape: { type: 'circle', center: [1, 0], radius: 1 } }],
  });
  close(pair.inertia, 3 * Math.PI);
  assert.deepEqual(pair.center, { x: 0, y: 0 });
});

test('bodyMassData has no center and no inertia without mass, and never throws', () => {
  const none = { mass: 0, center: null, inertia: 0 };
  const unit = { shape: { type: 'circle', center: [0, 0], radius: 1 } };
  assert.deepEqual(bodyMassData({ mass: 1, fixtures: [] }), none);
  for (const mass of [0, -1, Number.NaN, Infinity, '1', undefined]) {
    assert.deepEqual(bodyMassData({ mass, fixtures: [unit] }), none);
    assert.deepEqual(fixtureDensities({ mass, fixtures: [unit] }), [0]);
  }
  assert.deepEqual(bodyMassData({ mass: 1, fixtures: [null, { shape: { type: 'box' } }] }), none);
  assert.deepEqual(fixtureDensities({ mass: 1, fixtures: [null, { shape: { type: 'box' } }] }), [0, 0]);
  assert.deepEqual(bodyMassData(null), none);
  assert.deepEqual(bodyMassData(42), none);
  assert.deepEqual(fixtureDensities(null), []);
  assert.deepEqual(fixtureDensities({ mass: 1, fixtures: 7 }), []);
});

test('shapeFrame is the center of a circle, the center and angle of a box and the centroid of a polygon', () => {
  assert.deepEqual(shapeFrame({ type: 'circle', center: [0.5, -1], radius: 2 }), { x: 0.5, y: -1, angle: 0 });
  assert.deepEqual(shapeFrame({ type: 'box', center: [1, 2], width: 3, height: 4, angle: 0.7 }), { x: 1, y: 2, angle: 0.7 });
  const triangle = shapeFrame({ type: 'polygon', vertices: [[1, 1], [4, 1], [1, 7]] });
  near(triangle.x, 2);
  near(triangle.y, 3);
  assert.equal(triangle.angle, 0);
  assert.throws(() => shapeFrame({ type: 'star' }), TypeError);
});
