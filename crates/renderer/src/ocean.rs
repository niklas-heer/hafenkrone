//! Optional coastal pass for the street renderer. The replay and legacy live
//! renderer don't allocate these textures or compile the extra pipelines.
use super::*;

pub(super) struct Ocean {
    pub sky: RenderPipeline,
    pub water: RenderPipeline,
    pub group: BindGroup,
    masonry: RenderPipeline,
    ship: RenderPipeline,
    walkers: RenderPipeline,
    carts: RenderPipeline,
    // Keep sampled tile textures owned so WebGPU re-init and teardown destroy them.
    _waves: Owned<Texture>,
    _pattern: Owned<Texture>,
    reflection: Owned<TextureView>,
    depth: Owned<TextureView>,
    coast: Owned<Texture>,
    field: Option<coast::Coast>,
    clock: Owned<Buffer>,
    refresh: bool,
    frustum: culling::Frustum,
}

const TILE: u32 = 128;
const MIRROR: u32 = 384;
const UNIFORMS: usize = 36;

fn extent(w: u32, h: u32) -> Extent3d {
    Extent3d {
        width: w,
        height: h,
        depth_or_array_layers: 1,
    }
}

fn image(
    device: &Device,
    label: &str,
    size: Extent3d,
    format: TextureFormat,
    mips: u32,
    usage: TextureUsages,
) -> Texture {
    device.create_texture(&TextureDescriptor {
        label: Some(label),
        size,
        dimension: TextureDimension::D2,
        mip_level_count: mips,
        sample_count: 1,
        format,
        usage: usage | TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    })
}

fn upload(queue: &Queue, texture: &Texture, level: u32, data: &[u8]) {
    let width = texture.width() >> level;
    queue.write_texture(
        TexelCopyTextureInfo {
            texture,
            mip_level: level,
            origin: Origin3d::ZERO,
            aspect: TextureAspect::All,
        },
        data,
        TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(width * 4),
            rows_per_image: None,
        },
        extent(width, texture.height() >> level),
    );
}

// The source stores slopes, height and noise, so averaging uses linear values.
fn tile(viewer: &Viewer, bytes: &[u8]) -> (Texture, TextureView) {
    let tex = image(
        &viewer.device,
        "swell",
        extent(TILE, TILE),
        TextureFormat::Rgba8Unorm,
        TILE.ilog2() + 1,
        TextureUsages::COPY_DST,
    );
    let mut level = bytes.to_vec();
    for mip in 0..=TILE.ilog2() {
        upload(&viewer.queue, &tex, mip, &level);
        let width = (TILE >> mip) as usize;
        for y in 0..width / 2 {
            for x in 0..width / 2 {
                for c in 0..4 {
                    let i = 8 * (y * width + x) + c;
                    let j = i + 4 * width;
                    let sum = level[i] as u16
                        + level[i + 4] as u16
                        + level[j] as u16
                        + level[j + 4] as u16;
                    level[(y * width / 2 + x) * 4 + c] = ((sum + 2) / 4) as u8;
                }
            }
        }
        level.truncate(width * width);
    }
    let view = tex.create_view(&Default::default());
    (tex, view)
}

#[wasm_bindgen]
impl Viewer {
    // All four textures are independent of display resolution. The mirror
    // uses normalized screen coordinates, so a resize only invalidates its pose.
    pub fn init_ocean(
        &mut self,
        width: u32,
        height: u32,
        waves: &[u8],
        pattern: &[u8],
    ) -> Result<(), JsValue> {
        if width == 0
            || height == 0
            || width > 4096
            || height > 4096
            || waves.len() != (TILE * TILE * 4) as usize
            || pattern.len() != waves.len()
        {
            return Err("invalid sea maps".into());
        }
        let explicit_destroy = self.is_webgpu();
        let device = &self.device;
        let (waves_tex, waves) = tile(self, waves);
        let (pattern_tex, pattern) = tile(self, pattern);
        let coast = image(
            device,
            "coast distance",
            extent(width, height),
            TextureFormat::Rg16Float,
            1,
            TextureUsages::COPY_DST,
        );
        let coast_view = coast.create_view(&Default::default());
        let reflection = image(
            device,
            "quay reflection",
            extent(MIRROR, MIRROR),
            self.config.format,
            1,
            TextureUsages::RENDER_ATTACHMENT,
        )
        .create_view(&Default::default());
        let depth = make_depth(device, MIRROR, MIRROR, 1);
        let clock = device.create_buffer(&BufferDescriptor {
            label: Some("ocean clock"),
            size: (UNIFORMS * 4) as u64,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let entry = |binding, ty| BindGroupLayoutEntry {
            binding,
            ty,
            visibility: ShaderStages::FRAGMENT,
            count: None,
        };
        let texture = BindingType::Texture {
            sample_type: TextureSampleType::Float { filterable: true },
            view_dimension: TextureViewDimension::D2,
            multisampled: false,
        };
        let wave_sampler = device.create_sampler(&SamplerDescriptor {
            label: Some("wave_sampler"),
            address_mode_u: AddressMode::Repeat,
            address_mode_v: AddressMode::Repeat,
            address_mode_w: AddressMode::ClampToEdge,
            mag_filter: FilterMode::Linear,
            min_filter: FilterMode::Linear,
            mipmap_filter: MipmapFilterMode::Linear,
            anisotropy_clamp: 1,
            ..Default::default()
        });
        let layout = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
            label: Some("ocean layout"),
            entries: &[
                entry(
                    0,
                    BindingType::Buffer {
                        ty: BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                ),
                entry(1, texture),
                entry(2, texture),
                entry(3, texture),
                entry(4, texture),
                entry(5, BindingType::Sampler(SamplerBindingType::Filtering)),
            ],
        });
        let group = device.create_bind_group(&BindGroupDescriptor {
            label: Some("ocean maps"),
            layout: &layout,
            entries: &[
                BindGroupEntry {
                    binding: 0,
                    resource: clock.as_entire_binding(),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::TextureView(&waves),
                },
                BindGroupEntry {
                    binding: 2,
                    resource: BindingResource::TextureView(&pattern),
                },
                BindGroupEntry {
                    binding: 3,
                    resource: BindingResource::TextureView(&coast_view),
                },
                BindGroupEntry {
                    binding: 4,
                    resource: BindingResource::TextureView(&reflection),
                },
                BindGroupEntry {
                    binding: 5,
                    resource: BindingResource::Sampler(&wave_sampler),
                },
            ],
        });
        let shader = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("coastal water"),
            source: ShaderSource::Wgsl(
                concat!(
                    include_str!("shaders/common.wgsl"),
                    "\n",
                    include_str!("shaders/world.wgsl"),
                    "\n",
                    include_str!("shaders/crowd.wgsl"),
                    "\n",
                    include_str!("shaders/ocean.wgsl")
                )
                .into(),
            ),
        });
        let pipe =
            |vs: &str, fs: &str, buffers: &[Option<VertexBufferLayout<'_>>], mirror: bool| {
                let layouts = [Some(&self.live_layout), Some(&layout)];
                let pl = device.create_pipeline_layout(&PipelineLayoutDescriptor {
                    label: Some(fs),
                    bind_group_layouts: if mirror { &layouts[..1] } else { &layouts },
                    immediate_size: 0,
                });
                let is_water = fs == "fs_ocean";
                device.create_render_pipeline(&RenderPipelineDescriptor {
                    label: Some(fs),
                    layout: Some(&pl),
                    vertex: VertexState {
                        module: &shader,
                        entry_point: Some(vs),
                        buffers,
                        compilation_options: Default::default(),
                    },
                    fragment: Some(FragmentState {
                        module: &shader,
                        entry_point: Some(fs),
                        compilation_options: Default::default(),
                        targets: &[Some(ColorTargetState {
                            format: self.config.format,
                            blend: is_water.then_some(BlendState::ALPHA_BLENDING),
                            write_mask: ColorWrites::ALL,
                        })],
                    }),
                    primitive: PrimitiveState {
                        cull_mode: is_water.then_some(Face::Back),
                        ..Default::default()
                    },
                    depth_stencil: Some(DepthStencilState {
                        format: TextureFormat::Depth24Plus,
                        depth_write_enabled: Some(!buffers.is_empty()),
                        depth_compare: Some(CompareFunction::LessEqual),
                        stencil: Default::default(),
                        bias: Default::default(),
                    }),
                    multisample: MultisampleState {
                        count: if mirror { 1 } else { self.sample_count },
                        ..Default::default()
                    },
                    multiview_mask: None,
                    cache: None,
                })
            };
        let world = [Some(world_vertex_layout())];
        let sky = pipe("vs_sky", "fs_clouds", &[], false);
        let water = pipe("vs_water", "fs_ocean", &world, false);
        let masonry = pipe("vs_quay", "fs_mirror", &world, true);
        let ship = pipe(
            "vs_ship",
            "fs_mirror",
            &[Some(world_vertex_layout()), Some(instance_vertex_layout())],
            true,
        );
        let figures = [Some(figure_vertex_layout()), Some(figure_instance_layout())];
        let walkers = pipe("vs_mirror_walker", "fs_figure", &figures, true);
        let carts = pipe("vs_mirror_cart", "fs_figure", &figures, true);
        self.ocean = Some(Ocean {
            walkers,
            carts,
            sky,
            water,
            group,
            masonry,
            ship,
            _waves: Owned::new(waves_tex, explicit_destroy),
            _pattern: Owned::new(pattern_tex, explicit_destroy),
            reflection: Owned::new(reflection, explicit_destroy),
            depth: Owned::new(depth, explicit_destroy),
            coast: Owned::new(coast, explicit_destroy),
            field: None,
            clock: Owned::new(clock, explicit_destroy),
            refresh: false,
            frustum: culling::Frustum::unbounded(),
        });
        Ok(())
    }

    pub fn set_coast(&mut self, scale: f32, heights: &[f32]) -> Result<(), JsValue> {
        let sea = self.ocean.as_mut().ok_or("sea not initialized")?;
        if heights.len() != (sea.coast.width() * sea.coast.height()) as usize
            || !(2.0..=5.0).contains(&scale)
        {
            return Err("invalid coast heights".into());
        }
        sea.field = Some(coast::Coast::new(
            sea.coast.width() as usize,
            scale,
            heights,
        ));
        Ok(())
    }

    pub fn upload_coast(&mut self, walls: &[f32]) -> Result<(), JsValue> {
        let sea = self.ocean.as_mut().ok_or("sea not initialized")?;
        if !walls.len().is_multiple_of(4) {
            return Err("invalid quay footprints".into());
        }
        let pixels = sea
            .field
            .as_mut()
            .ok_or("missing coast heights")?
            .bake(walls);
        upload(&self.queue, &sea.coast, 0, bytemuck::cast_slice(pixels));
        Ok(())
    }

    pub fn near_coast(&self, frame: &[f32]) -> bool {
        frame.len() >= 51
            && self
                .ocean
                .as_ref()
                .and_then(|sea| sea.field.as_ref())
                .is_some_and(|field| field.visible(frame))
    }

    pub fn ocean_frame(&mut self, params: &[f32], refresh: bool) -> Result<(), JsValue> {
        let sea = self.ocean.as_mut().ok_or("sea not initialized")?;
        if params.len() != UNIFORMS {
            return Err("invalid ocean frame".into());
        }
        self.queue
            .write_buffer(&sea.clock, 0, bytemuck::cast_slice(params));
        sea.refresh = refresh;
        if refresh {
            // The mirror looks at reflected geometry. Negating the Y column
            // keeps objects above the screen whose reflections are visible.
            let mut mirror_vp = [0.; 16];
            mirror_vp.copy_from_slice(&params[..16]);
            for y in &mut mirror_vp[4..8] {
                *y = -*y;
            }
            sea.frustum = if self.culling_enabled {
                culling::Frustum::from_vp(&mirror_vp)
            } else {
                culling::Frustum::unbounded()
            };
        }
        Ok(())
    }
}

impl Ocean {
    pub fn reflect(
        &self,
        viewer: &Viewer,
        cmd: &mut CommandEncoder,
        walkers: u32,
        carts: u32,
        cam_pos: [f32; 3],
    ) {
        if !self.refresh {
            return;
        }
        let mut pass = cmd.begin_render_pass(&RenderPassDescriptor {
            label: Some("quay and merchant"),
            color_attachments: &[Some(RenderPassColorAttachment {
                view: &self.reflection,
                depth_slice: None,
                resolve_target: None,
                ops: Operations {
                    load: LoadOp::Clear(Color::TRANSPARENT),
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
        pass.set_bind_group(0, &viewer.live_group, &[]);
        pass.set_pipeline(&self.masonry);
        let mut last_vb0 = 0usize;
        let mut last_vb1 = 0usize;
        let mut last_ib = 0usize;
        const MIRROR_MAX_DIST_SQ: f32 = 64.0 * 64.0;
        for chunk in viewer.world_chunks.values().filter(|c| {
            c.role == ROLE_OPAQUE
                && c.overview_count > 0
                && c.bounds.is_none_or(|b| {
                    b.max[1] > 0.02 && b.dist_sq_to_point(cam_pos) <= MIRROR_MAX_DIST_SQ
                })
                && self.frustum.intersects_aabb(c.bounds)
        }) {
            let vb = (&*chunk.vertices as *const Buffer) as usize;
            let ib = (&*chunk.indices as *const Buffer) as usize;
            if vb != last_vb0 {
                pass.set_vertex_buffer(0, chunk.vertices.slice(..));
                last_vb0 = vb;
            }
            if ib != last_ib {
                pass.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                last_ib = ib;
            }
            pass.draw_indexed(chunk.first..chunk.first + chunk.overview_count, 0, 0..1);
        }
        // A quay can reflect a crane or a yard worker outside the ordinary camera.
        // Match the camera and shadow passes' offsets into the shared pose stream.
        pass.set_pipeline(&self.ship);
        for (&key, chunk) in &viewer.instanced_chunks {
            if (key != 900 && key < 0x4000_0000)
                || chunk.instance_count == 0
                || !self.frustum.intersects_aabb(chunk.world_bounds)
            {
                continue;
            }
            let (instances, start) = viewer.instances(chunk);
            let vb0 = (&*chunk.vertices as *const Buffer) as usize;
            let vb1 = (instances as *const Buffer) as usize;
            let ib = (&*chunk.indices as *const Buffer) as usize;
            if vb0 != last_vb0 {
                pass.set_vertex_buffer(0, chunk.vertices.slice(..));
                last_vb0 = vb0;
            }
            if vb1 != last_vb1 {
                pass.set_vertex_buffer(1, instances.slice(..));
                last_vb1 = vb1;
            }
            if ib != last_ib {
                pass.set_index_buffer(chunk.indices.slice(..), IndexFormat::Uint32);
                last_ib = ib;
            }
            pass.draw_indexed(0..chunk.index_count, 0, start..start + chunk.instance_count);
        }
        for (pipeline, vertices, instances, indices, count, size) in [
            (
                &self.walkers,
                &viewer.walker_vertices,
                &viewer.walker_instances,
                &viewer.walker_indices,
                walkers,
                viewer.walker_index_count,
            ),
            (
                &self.carts,
                &viewer.cart_vertices,
                &viewer.cart_instances,
                &viewer.cart_indices,
                carts,
                viewer.cart_index_count,
            ),
        ] {
            if count == 0 {
                continue;
            }
            pass.set_pipeline(pipeline);
            pass.set_vertex_buffer(0, vertices.slice(..));
            pass.set_vertex_buffer(1, instances.slice(..));
            pass.set_index_buffer(indices.slice(..), IndexFormat::Uint32);
            pass.draw_indexed(0..size, 0, 0..count);
        }
        if let Some(fx) = &viewer.effects {
            fx.draw_mirror(&mut pass);
        }
    }
}
