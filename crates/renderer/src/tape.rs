//! Lists of draw calls that hardly change from frame to frame.
//!
//! A city takes about a thousand commands per frame, and while the camera rests
//! they are the same every time. WebGPU can record such a list once and replay
//! it with a single command. That spares the browser from checking each one
//! again and, in Safari, from sending each one to another process.
use super::*;
use std::hash::{Hash, Hasher};
use std::ops::Range;

#[derive(Clone, PartialEq, Eq, Hash)]
pub(super) struct Draw<'a> {
    pub pipeline: &'a RenderPipeline,
    /// The buffer and the byte its first vertex starts at.
    pub vertices: (&'a Buffer, u64),
    pub instances: Option<&'a Buffer>,
    pub indices: (&'a Buffer, IndexFormat),
    pub range: Range<u32>,
    pub copies: Range<u32>,
}

/// Where a list draws to. A recording only fits the pass it was made for.
pub(super) struct Stage<'a> {
    pub device: &'a Device,
    pub group: &'a BindGroup,
    pub color: Option<TextureFormat>,
    pub depth: TextureFormat,
    pub samples: u32,
    /// WebGL gains nothing from a recording.
    pub replay: bool,
}

/// Mixes the ids of buffers and pipelines. wgpu never hands out an id twice.
#[derive(Default)]
struct Mix(u64);
impl Hasher for Mix {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.write_u64(u64::from(b));
        }
    }
    fn write_u32(&mut self, v: u32) {
        self.write_u64(u64::from(v));
    }
    fn write_usize(&mut self, v: usize) {
        self.write_u64(v as u64);
    }
    fn write_u64(&mut self, v: u64) {
        self.0 = (self.0.rotate_left(5) ^ v).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        self.0 ^= self.0 >> 29;
    }
}

/// A list has to stay the same this many frames before it is worth recording.
const SETTLED: u8 = 4;

#[derive(Default)]
struct Reel {
    key: u64,
    frames: u8,
    bundle: Option<RenderBundle>,
}

impl Reel {
    fn play<'a>(&mut self, stage: &Stage<'a>, pass: &mut RenderPass<'a>, draws: &[Draw<'a>]) {
        if draws.is_empty() {
            return;
        }
        let mut key = Mix::default();
        (stage.group, draws).hash(&mut key);
        if key.finish() != self.key {
            *self = Self {
                key: key.finish(),
                ..Default::default()
            };
        }
        self.frames = self.frames.saturating_add(1);
        if !stage.replay || self.frames < SETTLED {
            submit(pass, draws);
            return;
        }
        let colors = [stage.color];
        let bundle = self.bundle.get_or_insert_with(|| {
            let mut encoder = stage
                .device
                .create_render_bundle_encoder(&RenderBundleEncoderDescriptor {
                    label: Some("tape"),
                    color_formats: if stage.color.is_some() { &colors } else { &[] },
                    depth_stencil: Some(RenderBundleDepthStencil {
                        format: stage.depth,
                        depth_read_only: false,
                        // These depth formats have no stencil, and wgpu says so to the pass.
                        stencil_read_only: true,
                    }),
                    sample_count: stage.samples,
                    multiview: None,
                });
            encoder.set_bind_group(0, stage.group, &[]);
            submit(&mut encoder, draws);
            encoder.finish(&RenderBundleDescriptor { label: Some("tape") })
        });
        pass.execute_bundles([&*bundle]);
        pass.set_bind_group(0, stage.group, &[]);
    }
}

/// The recordings of one pass, by how often their lists change. See `pace`.
#[derive(Default)]
pub(super) struct Tape([Reel; 2]);

impl Tape {
    /// Draws the lists. Group zero of the stage is bound before and after. Every
    /// other state of the pass is undefined afterwards.
    pub fn play<'a>(
        &mut self,
        stage: &Stage<'a>,
        pass: &mut RenderPass<'a>,
        lists: &[Vec<Draw<'a>>; 3],
    ) {
        for (reel, draws) in self.0.iter_mut().zip(lists) {
            reel.play(stage, pass, draws);
        }
        submit(pass, &lists[2]);
    }
}

/// One tape for each pass that is drawn every frame.
#[derive(Default)]
pub(super) struct Tapes {
    pub camera: Tape,
    pub shadows: Tape,
    pub mirror: Tape,
}

pub(super) fn submit<'a>(pass: &mut impl util::RenderEncoder<'a>, draws: &[Draw<'a>]) {
    let mut last: Option<&Draw<'a>> = None;
    for draw in draws {
        if last.is_none_or(|l| l.pipeline != draw.pipeline) {
            pass.set_pipeline(draw.pipeline);
        }
        if last.is_none_or(|l| l.vertices != draw.vertices) {
            pass.set_vertex_buffer(0, Some(draw.vertices.0.slice(draw.vertices.1..)));
        }
        if let Some(instances) = draw.instances {
            if last.is_none_or(|l| l.instances != draw.instances) {
                pass.set_vertex_buffer(1, Some(instances.slice(..)));
            }
        }
        if last.is_none_or(|l| l.indices != draw.indices) {
            pass.set_index_buffer(draw.indices.0.slice(..), draw.indices.1);
        }
        pass.draw_indexed(draw.range.clone(), 0, draw.copies.clone());
        last = Some(draw);
    }
}

impl InstancedChunk {
    /// 0 stands still, 1 turns or sways in one place, 2 walks about. People come and
    /// go, which shifts the others in their buffer, so their lists never settle.
    pub fn pace(&self) -> usize {
        match self.pose {
            None => 0,
            Some((PoseStream::Buildings, _)) => 1,
            Some((PoseStream::Characters, _)) => 2,
        }
    }
}

impl WorldChunk {
    pub fn draw<'a>(&'a self, pipeline: &'a RenderPipeline, count: u32) -> Draw<'a> {
        Draw {
            pipeline,
            vertices: (&self.vertices, 0),
            instances: None,
            indices: (&self.indices, IndexFormat::Uint32),
            range: self.first..self.first + count,
            copies: 0..1,
        }
    }
}

impl Viewer {
    pub(super) fn draw_instanced<'a>(
        &'a self,
        pipeline: &'a RenderPipeline,
        chunk: &'a InstancedChunk,
    ) -> Draw<'a> {
        // The camera, reflection and shadow passes must use the same pose offsets.
        let (instances, start) = self.instances(chunk);
        Draw {
            pipeline,
            vertices: (&chunk.vertices, 0),
            instances: Some(instances),
            indices: (&chunk.indices, IndexFormat::Uint32),
            range: 0..chunk.index_count,
            copies: start..start + chunk.instance_count,
        }
    }
}
