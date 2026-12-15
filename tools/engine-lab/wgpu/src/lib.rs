use std::collections::BTreeMap;
use wasm_bindgen::prelude::*;
use wgpu::{util::DeviceExt, *};

#[wasm_bindgen]
pub struct Viewer {
    surface: Surface<'static>,
    device: Device,
    queue: Queue,
    pipeline: RenderPipeline,
    actors: RenderPipeline,
    instances: Buffer,
    config: SurfaceConfiguration,
    depth: TextureView,
    camera: Buffer,
    group: BindGroup,
    chunks: BTreeMap<u32, (Buffer, Buffer, u32)>,
}

#[wasm_bindgen]
pub async fn init_view(canvas: web_sys::HtmlCanvasElement) -> Result<Viewer, JsValue> {
    let (width, height) = (canvas.width(), canvas.height());
    let instance = Instance::default();
    let surface = instance
        .create_surface(SurfaceTarget::Canvas(canvas))
        .map_err(|e| e.to_string())?;
    let adapter = instance
        .request_adapter(&RequestAdapterOptions {
            compatible_surface: Some(&surface),
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())?;
    let (device, queue) = adapter
        .request_device(&DeviceDescriptor::default())
        .await
        .map_err(|e| e.to_string())?;
    let mut config = surface
        .get_default_config(&adapter, width, height)
        .ok_or("no config")?;
    config.format = config.format.remove_srgb_suffix();
    surface.configure(&device, &config);
    let shader = device.create_shader_module(include_wgsl!("color.wgsl"));
    let layout = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
        label: None,
        entries: &[BindGroupLayoutEntry {
            binding: 0,
            visibility: ShaderStages::VERTEX_FRAGMENT,
            ty: BindingType::Buffer {
                ty: BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        }],
    });
    let pipeline_layout = device.create_pipeline_layout(&PipelineLayoutDescriptor {
        label: None,
        bind_group_layouts: &[Some(&layout)],
        immediate_size: 0,
    });
    let make_pipeline = |entry: &str, buffer| {
        device.create_render_pipeline(&RenderPipelineDescriptor {
            label: None,
            layout: Some(&pipeline_layout),
            vertex: VertexState {
                module: &shader,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                buffers: &[Some(buffer)],
            },
            fragment: Some(FragmentState {
                module: &shader,
                entry_point: Some("fs"),
                compilation_options: Default::default(),
                targets: &[Some(config.format.into())],
            }),
            depth_stencil: Some(DepthStencilState {
                format: TextureFormat::Depth24Plus,
                depth_write_enabled: Some(true),
                depth_compare: Some(CompareFunction::LessEqual),
                stencil: Default::default(),
                bias: Default::default(),
            }),
            primitive: PrimitiveState {
                cull_mode: Some(Face::Back),
                ..Default::default()
            },
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        })
    };
    let pipeline = make_pipeline(
        "vs",
        VertexBufferLayout {
            array_stride: 24,
            step_mode: VertexStepMode::Vertex,
            attributes: const { &vertex_attr_array![0=>Float32x3,1=>Float32x3] },
        },
    );
    let actors = make_pipeline(
        "actor",
        VertexBufferLayout {
            array_stride: 16,
            step_mode: VertexStepMode::Instance,
            attributes: const { &vertex_attr_array![0=>Float32x4] },
        },
    );
    let depth = make_depth(&device, width, height);
    let make = |contents: &[u8], usage| {
        device.create_buffer_init(&util::BufferInitDescriptor {
            label: None,
            contents,
            usage,
        })
    };
    let instances = make(&[0; 16], BufferUsages::VERTEX | BufferUsages::COPY_DST);
    let camera = make(&[0; 80], BufferUsages::UNIFORM | BufferUsages::COPY_DST);
    let group = device.create_bind_group(&BindGroupDescriptor {
        label: None,
        layout: &layout,
        entries: &[BindGroupEntry {
            binding: 0,
            resource: camera.as_entire_binding(),
        }],
    });
    Ok(Viewer {
        surface,
        device,
        queue,
        pipeline,
        actors,
        config,
        depth,
        camera,
        group,
        instances,
        chunks: BTreeMap::new(),
    })
}

fn make_depth(device: &Device, width: u32, height: u32) -> TextureView {
    device
        .create_texture(&TextureDescriptor {
            label: None,
            size: Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: TextureFormat::Depth24Plus,
            usage: TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
        })
        .create_view(&Default::default())
}

#[wasm_bindgen]
impl Viewer {
    pub fn resize(&mut self, width: u32, height: u32) {
        self.config.width = width;
        self.config.height = height;
        self.surface.configure(&self.device, &self.config);
        self.depth = make_depth(&self.device, width, height);
    }

    pub fn remove(&mut self, key: u32) {
        self.chunks.remove(&key);
    }

    pub fn upload(&mut self, key: u32, data: &[f32], triangles: &[u32]) {
        let make = |contents: &[u8], usage| {
            self.device.create_buffer_init(&util::BufferInitDescriptor {
                label: None,
                contents,
                usage,
            })
        };
        let vertices = make(bytemuck::cast_slice(data), BufferUsages::VERTEX);
        let indices = make(bytemuck::cast_slice(triangles), BufferUsages::INDEX);
        self.chunks
            .insert(key, (vertices, indices, triangles.len() as u32));
    }

    pub fn draw(&mut self, view: &[f32], agents: &[f32]) -> Result<(), JsValue> {
        if view.len() != 20 || !agents.len().is_multiple_of(4) {
            return Err("invalid frame".into());
        }
        let bytes = bytemuck::cast_slice(agents);
        if bytes.len() as u64 > self.instances.size() {
            self.instances = self.device.create_buffer(&BufferDescriptor {
                label: None,
                size: bytes.len().next_power_of_two() as u64,
                usage: BufferUsages::VERTEX | BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
        }
        if !bytes.is_empty() {
            self.queue.write_buffer(&self.instances, 0, bytes);
        }
        let target = match self.surface.get_current_texture() {
            CurrentSurfaceTexture::Success(t) | CurrentSurfaceTexture::Suboptimal(t) => t,
            _ => return Err("surface unavailable".into()),
        };
        self.queue
            .write_buffer(&self.camera, 0, bytemuck::cast_slice(view));
        let color = target.texture.create_view(&Default::default());
        let mut cmd = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = cmd.begin_render_pass(&RenderPassDescriptor {
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: &color,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations {
                        load: LoadOp::Clear(Color::BLACK),
                        store: StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                    view: &self.depth,
                    depth_ops: Some(Operations {
                        load: LoadOp::Clear(1.),
                        store: StoreOp::Discard,
                    }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.group, &[]);
            for (&key, (vertices, indices, count)) in &self.chunks {
                pass.set_vertex_buffer(0, vertices.slice(..));
                pass.set_index_buffer(indices.slice(..), IndexFormat::Uint32);
                // Only chunk zero contains water.
                let instance = u32::from(key != 0);
                pass.draw_indexed(0..*count, 0, instance..instance + 1);
            }
            pass.set_pipeline(&self.actors);
            pass.set_vertex_buffer(0, self.instances.slice(..));
            pass.draw(0..72, 0..(agents.len() / 4) as u32);
        }
        self.queue.submit([cmd.finish()]);
        self.queue.present(target);
        Ok(())
    }
}
