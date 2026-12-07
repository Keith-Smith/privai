import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import axios from 'axios';
import './index.css';
import NodeInspector from './NodeInspector';
import UnlockVault from './UnlockVault';
import DeletionQueue from './DeletionQueue';
import DigitalTwinFeed from './DigitalTwinFeed';
import OnboardingWizard from './OnboardingWizard';

const statusColors = {
  'Keep': '#10b981',    // emerald-500
  'Monitor': '#f59e0b', // amber-500
  'Redact': '#ef4444',  // red-500
  'Reject': '#4b5563',  // gray-600
  'Processing': '#fcd34d', // amber-300
  'Unverified': '#a8a29e', // stone-400
  'default': '#8b5cf6'
};

export default function App() {
  const svgRef = useRef(null);
  const containerRef = useRef(null);
  const simulationRef = useRef(null);
  const [nodes, setNodes] = useState([]);
  const [links, setLinks] = useState([]);
  const [selectedNode, setSelectedNode] = useState(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [error, setError] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isVaultUnlocked, setIsVaultUnlocked] = useState(false);
  const [appState, setAppState] = useState('checking_status');
  const [deletionQueue, setDeletionQueue] = useState([]);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [seedData, setSeedData] = useState(null);
  const [viewMode, setViewMode] = useState('graph');
  const [threatData, setThreatData] = useState(null);
  const [isScanning, setIsScanning] = useState(false);

  useEffect(() => {
    const checkStatus = async () => {
      try {
        const response = await axios.get('http://localhost:5000/api/vault/status');
        const data = response.data;
        if (!data.configured) {
          setAppState('onboarding');
        } else if (!data.unlocked) {
          setAppState('unlock');
        } else {
          setAppState('vault');
          setIsVaultUnlocked(true);
          // If status returns seed_data, we could set it, but assuming we can proceed without it or fetch it.
          if (data.seed_data) {
            setSeedData(data.seed_data);
          }
        }
      } catch (err) {
        console.error('Error fetching vault status', err);
        setAppState('onboarding');
      }
    };
    checkStatus();
  }, []);

  useEffect(() => {
    if (!isVaultUnlocked || appState !== 'vault') return;
    let intervalId;
    
    const pollStatus = async () => {
      try {
        const res = await axios.get('http://localhost:5000/api/scan/status');
        setNodes(res.data.nodes || []);
        setLinks(res.data.links || []);
        if (res.data.is_running) {
          setIsScanning(true);
        } else {
          setIsScanning(false);
        }
      } catch (e) {
        console.error("Polling error", e);
      }
    };

    pollStatus(); // initial fetch

    if (isScanning) {
      intervalId = setInterval(pollStatus, 1500);
    }
    return () => clearInterval(intervalId);
  }, [isVaultUnlocked, appState, isScanning]);

  const triggerScan = async () => {
    if (isScanning) return;
    setIsScanning(true);
    setNodes([{id: 'User Identity', group: 'center', radius: 45, status: 'Keep', label: 'User Identity'}]);
    setLinks([]);
    try {
      await axios.post('http://localhost:5000/api/scan/start', { seed_data: seedData });
    } catch(e) {
      console.error(e);
      setIsScanning(false);
    }
  };

  if (error) {
    throw error;
  }

    const isD3Initialized = useRef(false);

  useEffect(() => {
    if (!svgRef.current || !containerRef.current) return;
    if (!isD3Initialized.current) {
      isD3Initialized.current = true;
      const width = containerRef.current.clientWidth;
      const height = containerRef.current.clientHeight;

      const svg = d3.select(svgRef.current)
        .attr('viewBox', [0, 0, width, height]);

      svg.selectAll('*').remove();
      const defs = svg.append('defs');
      
      ['Keep', 'Monitor', 'Redact', 'Reject', 'Unverified', 'center'].forEach(status => {
        const color = status === 'center' ? '#3b82f6' : (statusColors[status] || '#a8a29e');
        const filter = defs.append('filter')
          .attr('id', `glow-${status}`)
          .attr('x', '-50%')
          .attr('y', '-50%')
          .attr('width', '200%')
          .attr('height', '200%');
          
        filter.append('feGaussianBlur')
          .attr('stdDeviation', status === 'center' ? '6' : '3')
          .attr('result', 'coloredBlur');
          
        const feMerge = filter.append('feMerge');
        feMerge.append('feMergeNode').attr('in', 'coloredBlur');
        feMerge.append('feMergeNode').attr('in', 'SourceGraphic');
      });

      svg.append('g').attr('class', 'links');
      svg.append('g').attr('class', 'nodes');

      simulationRef.current = d3.forceSimulation()
        .force('link', d3.forceLink().id(d => d.id).distance(180))
        .force('charge', d3.forceManyBody().strength(-800))
        .force('center', d3.forceCenter(width / 2, height / 2))
        .force('collide', d3.forceCollide().radius(d => d.radius + 20).iterations(3));
    }

    if (!nodes || nodes.length === 0) return;

    const svg = d3.select(svgRef.current);
    const simulation = simulationRef.current;

    // Use a map to retain old positions
    const oldNodes = new Map(simulation.nodes().map(d => [d.id, d]));
    const newNodes = nodes.map(d => {
      const old = oldNodes.get(d.id);
      return old ? { ...d, x: old.x, y: old.y, vx: old.vx, vy: old.vy } : { ...d };
    });

    // Ensure links always use string IDs before passing to D3 so the physics engine cleanly rebinds them to newNodes
    const mappedLinks = links.map(l => ({
      ...l,
      source: typeof l.source === 'object' ? l.source.id : l.source,
      target: typeof l.target === 'object' ? l.target.id : l.target
    }));

    const link = svg.select('.links')
      .selectAll('line')
      .data(mappedLinks, d => `${d.source}-${d.target}`)
      .join('line')
      .attr('class', 'link')
      .attr('stroke', d => (d.target.group === 'center' ? '#ffffff' : (statusColors[d.target.status] || '#94a3b8')))
      .attr('stroke-width', d => d.target.status === 'Redact' ? 1.5 : 3)
      .attr('stroke-dasharray', d => d.target.status === 'Redact' ? '6 6' : 'none');

    const node = svg.select('.nodes')
      .selectAll('g.node')
      .data(newNodes, d => d.id)
      .join(
        enter => {
          const g = enter.append('g')
            .attr('class', d => d.group === 'center' ? 'node central-node' : 'node')
            .call(d3.drag()
              .on('start', (event, d) => {
                if (!event.active) simulation.alphaTarget(0.3).restart();
                d.fx = d.x; d.fy = d.y;
              })
              .on('drag', (event, d) => { d.fx = event.x; d.fy = event.y; })
              .on('end', (event, d) => {
                if (!event.active) simulation.alphaTarget(0);
                d.fx = null; d.fy = null;
              })
            );

          g.append('circle')
            .attr('r', d => d.radius)
            .attr('fill', d => d.group === 'center' ? '#3b82f6' : (statusColors[d.status] || '#a8a29e'))
            .style('filter', d => d.group === 'center' ? 'url(#glow-center)' : `url(#glow-${d.status})`)
            .classed('pulsating', d => d.status === 'Processing');

          g.append('text')
            .attr('text-anchor', 'middle')
            .attr('dy', d => d.group === 'center' ? '.35em' : d.radius + 22)
            .text(d => d.group === 'center' ? 'User Identity' : d.label || d.id);
            
          g.on('click', (event, d) => {
            setSelectedNode(d);
            setIsSidebarOpen(true);
          });
          return g;
        },
        update => {
          update.select('circle')
            .attr('fill', d => d.group === 'center' ? '#3b82f6' : (statusColors[d.status] || '#a8a29e'))
            .style('filter', d => d.group === 'center' ? 'url(#glow-center)' : `url(#glow-${d.status})`)
            .classed('pulsating', d => d.status === 'Processing');
          return update;
        }
      );

    simulation.nodes(newNodes);
    simulation.force('link').links(mappedLinks);
    simulation.alpha(0.3).restart();

    simulation.on('tick', () => {
      link
        .attr('x1', d => d.source.x)
        .attr('y1', d => d.source.y)
        .attr('x2', d => d.target.x)
        .attr('y2', d => d.target.y);
      node.attr('transform', d => `translate(${d.x},${d.y})`);
    });

  }, [nodes, links]);

  const handleStatusChange = async (nodeId, newStatus) => {
    const targetNode = nodes.find(n => n.id === nodeId);
    if (!targetNode) return;
    
    // Set processing state visually
    const safeId = nodeId.replace(/[^a-zA-Z0-9-]/g, '_');
    const processingColor = statusColors['Processing'];
    setNodes(prev => prev.map(n => n.id === nodeId ? { ...n, status: 'Processing' } : n));
    
    const nodeEl = d3.select(`#node-${safeId}`);
    nodeEl.select('circle')
      .transition().duration(300)
      .attr('fill', processingColor)
      .style('filter', `url(#glow-Processing)`)
      .attr('class', 'pulsating');

    try {
      const response = await axios.post('http://localhost:5000/api/action', {
        node_id: nodeId,
        action_type: newStatus,
        node_metadata: targetNode
      });
      
      if (newStatus === 'Redact') {
        setDeletionQueue(prev => [...prev, { nodeId, email: response.data.email_draft }]);
        setIsQueueOpen(true);
      }
      
      if (response.data.sub_nodes && response.data.sub_nodes.length > 0) {
        setNodes(prev => [...prev.map(n => n.id === nodeId ? { ...n, status: newStatus } : n), ...response.data.sub_nodes]);
        const newLinks = response.data.sub_nodes.map(sn => ({ source: nodeId, target: sn.id }));
        setLinks(prev => [...prev, ...newLinks]);
      } else {
        setNodes(prev => prev.map(n => n.id === nodeId ? { ...n, status: newStatus } : n));
      }
    } catch (err) {
      console.error("Error performing action", err);
      setNodes(prev => prev.map(n => n.id === nodeId ? { ...n, status: newStatus } : n));
    }

    // Update selectedNode state if it's currently selected
    if (selectedNode && selectedNode.id === nodeId) {
      setSelectedNode({ ...selectedNode, status: newStatus });
    }

    // Update D3 visuals directly for smooth transition
    const newColor = statusColors[newStatus];
    
    const finalNodeEl = d3.select(`#node-${safeId}`);
    finalNodeEl.select('circle')
      .attr('class', '') // remove pulsating
      .transition().duration(300)
      .attr('fill', newColor)
      .style('filter', `url(#glow-${newStatus})`);
      
    const linkEl = d3.select(`#link-${safeId}`);
    linkEl.transition().duration(300)
      .attr('stroke', newColor)
      .attr('stroke-width', newStatus === 'Redact' ? 1.5 : (newStatus === 'Monitor' ? 2.5 : 4))
      .attr('stroke-dasharray', newStatus === 'Redact' ? '6 6' : 'none');
  };

  const handleWipe = async () => {
    if (window.confirm("WARNING: This will permanently delete your master password, identity anchors, and all scraped data. Are you sure?")) {
      try {
        await axios.post('http://localhost:5000/api/vault/wipe');
        setAppState('onboarding');
        setIsVaultUnlocked(false);
        setNodes([]);
        setLinks([]);
        setSeedData(null);
      } catch (err) {
        console.error("Error wiping data:", err);
      }
    }
  };

  if (appState === 'checking_status') {
    return (
      <div className="app-container" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', color: '#fff' }}>
        <h2>Loading...</h2>
      </div>
    );
  }

  return (
    <div className="app-container" style={{ position: 'relative', overflow: 'hidden' }}>
      <header className="header">
        <h1>PrivAI <span>Identity Graph</span></h1>
        <div className="header-actions" style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
          {viewMode === 'graph' && (
            <button 
              onClick={triggerScan}
              disabled={isScanning}
              style={{
                background: isScanning ? '#374151' : 'linear-gradient(135deg, #dc2626, #991b1b)',
                color: 'white', border: 'none', padding: '8px 16px',
                borderRadius: '8px', cursor: isScanning ? 'not-allowed' : 'pointer', fontWeight: 'bold',
                boxShadow: isScanning ? 'none' : '0 4px 14px rgba(220,38,38,0.4)'
              }}
            >
              {isScanning ? '⟳ Scanning Web...' : '🎯 Run Threat & Persona Search'}
            </button>
          )}
          <button 
            onClick={handleWipe}
            style={{
              background: '#ef4444', color: 'white', border: 'none', padding: '8px 16px',
              borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold'
            }}
          >
            Wipe System & Data
          </button>
          <button 
            onClick={() => setIsQueueOpen(true)}
            style={{
              background: '#3b82f6', color: 'white', border: 'none', padding: '8px 16px',
              borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold'
            }}
          >
            Queue ({deletionQueue.length})
          </button>
        </div>
        <div className="legend">
          <div className="legend-item">
            <div className="legend-color" style={{ backgroundColor: statusColors['Keep'], boxShadow: `0 0 10px ${statusColors['Keep']}` }}></div>
            <span>Keep</span>
          </div>
          <div className="legend-item">
            <div className="legend-color" style={{ backgroundColor: statusColors['Monitor'], boxShadow: `0 0 10px ${statusColors['Monitor']}` }}></div>
            <span>Monitor</span>
          </div>
          <div className="legend-item">
            <div className="legend-color" style={{ backgroundColor: statusColors['Redact'], boxShadow: `0 0 10px ${statusColors['Redact']}` }}></div>
            <span>Redact</span>
          </div>
          <div className="legend-item">
            <div className="legend-color" style={{ backgroundColor: '#a8a29e', boxShadow: `0 0 10px #a8a29e` }}></div>
            <span>Unverified</span>
          </div>
        </div>
      </header>
      
      <div style={{ display: viewMode === 'graph' ? 'block' : 'none', width: '100%', height: '100%' }}>
        <div className="graph-container" ref={containerRef}>
          {isLoading ? (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', color: '#fff', fontSize: '1.2rem', flexDirection: 'column' }}>
              <div className="spinner" style={{ border: '4px solid rgba(255, 255, 255, 0.1)', borderTop: '4px solid #3b82f6', borderRadius: '50%', width: '40px', height: '40px', animation: 'spin 1s linear infinite', marginBottom: '16px' }}></div>
              Building OSINT tree...
              <style>
                {`
                  @keyframes spin {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                  }
                `}
              </style>
            </div>
          ) : (
            <svg ref={svgRef}></svg>
          )}
        </div>
      </div>

      <div style={{ display: viewMode === 'feed' ? 'block' : 'none', width: '100%', height: '100%', overflow: 'auto' }}>
        <DigitalTwinFeed seedData={seedData} onViewModeChange={setViewMode} threatData={threatData} />
      </div>

      {isSidebarOpen && (
        <NodeInspector 
          node={selectedNode} 
          onClose={() => setIsSidebarOpen(false)} 
          onStatusChange={handleStatusChange} 
          seedData={seedData}
          updateSeedData={setSeedData}
          nodes={nodes}
          onViewModeChange={setViewMode}
          onScanComplete={setThreatData}
          onTriggerScan={triggerScan}
          isScanning={isScanning}
        />
      )}

      <DeletionQueue 
        queue={deletionQueue} 
        isOpen={isQueueOpen} 
        onClose={() => setIsQueueOpen(false)} 
      />

      {appState === 'onboarding' && (
        <OnboardingWizard onComplete={() => setAppState('unlock')} />
      )}

      {appState === 'unlock' && (
        <UnlockVault onUnlock={(data) => {
          setSeedData(data);
          setIsVaultUnlocked(true);
          setAppState('vault');
        }} />
      )}
    </div>
  );
}
